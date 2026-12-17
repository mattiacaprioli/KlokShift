import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { createAgent, createMiddleware, ToolMessage, toolCallLimitMiddleware } from "langchain";
import { daysMentioned, normalize, weekdayOf, type Weekday } from "./days.js";
import { dayPartFilter } from "./daypart.js";
import { conversationVenue, type VenueRef } from "./venue.js";
import { spokenDayGuard, upcomingWeek } from "./weeks.js";

// L'agente del Copilot: LangChain gestisce il ciclo modello → tool → modello,
// i middleware mettono i limiti (come nel passo 9 di mini-original-ai).

export const MAX_TOOL_CALLS = 8; // specifica, requisiti non funzionali
// Il limite di sicurezza di LangGraph (25 passi di default) deve stare SOPRA il nostro:
// ogni giro modello → tool consuma circa 3 passi, quindi 8 tool ne vogliono più di 25.
export const RECURSION_LIMIT = 4 * MAX_TOOL_CALLS + 10;
const MAX_TOOL_CHARS = 6000; // un risultato troppo lungo riempie il contesto del modello

/** I tool MCP possono rispondere a blocchi; alcuni modelli (Ollama) vogliono solo testo. */
export const toolResultToText = createMiddleware({
  name: "ToolResultToText",
  wrapToolCall: async (request, handler) => {
    const result = await handler(request);
    if (!ToolMessage.isInstance(result)) return result;

    const text =
      typeof result.content === "string"
        ? result.content
        : result.content.map((b) => ("text" in b && typeof b.text === "string" ? b.text : JSON.stringify(b))).join("\n\n");

    return new ToolMessage({
      content: text.slice(0, MAX_TOOL_CHARS),
      tool_call_id: result.tool_call_id,
      name: result.name,
      artifact: result.artifact,
      status: result.status,
    });
  },
});

/** Una riga di log per ogni tool chiamato: nome, argomenti, durata, esito. Mai il risultato (dati personali). */
export interface ToolCallLog {
  event: "copilot.tool_call";
  tool: string;
  args: unknown;
  durationMs: number;
  ok: boolean;
  conversationId?: string;
}
export type ToolCallLogger = (entry: ToolCallLog) => void;

/** JSON su una riga: in M5 lo legge CloudWatch Logs Insights. */
export const jsonToolCallLogger: ToolCallLogger = (entry) => console.info(JSON.stringify(entry));

/** Osservabilità: senza questo log non si sa se il modello ha usato i dati o se li ha inventati. */
export function toolCallLogger(log: ToolCallLogger) {
  return createMiddleware({
    name: "ToolCallLogger",
    wrapToolCall: async (request, handler) => {
      const started = performance.now();
      let ok = false;
      try {
        const result = await handler(request);
        ok = !(ToolMessage.isInstance(result) && result.status === "error");
        return result;
      } finally {
        log({
          event: "copilot.tool_call",
          tool: request.toolCall.name,
          args: request.toolCall.args,
          durationMs: Math.round(performance.now() - started),
          ok,
        });
      }
    },
  });
}

const PROPOSE_TOOL = "klokshift_propose_schedule";

function refuse(request: { toolCall: { id?: string; name: string } }, content: string) {
  return new ToolMessage({ content, tool_call_id: request.toolCall.id ?? "", name: request.toolCall.name, status: "error" });
}

/**
 * I giorni dei modelli li decide il manager (M3b). Un modello piccolo, davanti a «prepara
 * la settimana dai modelli», sceglie da solo lunedì–venerdì: qui ogni giorno passato a
 * propose_schedule deve comparire nei messaggi del manager, se no lo strumento non parte
 * e il modello riceve l'istruzione di chiedere.
 */
export function templateDaysGuard(userTexts: readonly string[]) {
  const said = new Set<Weekday>();
  for (const text of userTexts) daysMentioned(text).forEach((d) => said.add(d));

  return createMiddleware({
    name: "TemplateDaysGuard",
    wrapToolCall: async (request, handler) => {
      if (request.toolCall.name !== PROPOSE_TOOL) return handler(request);
      const templates = (request.toolCall.args as { templates?: { days?: unknown }[] }).templates ?? [];
      const days = templates.flatMap((t) => (Array.isArray(t.days) ? t.days : []));
      const invented = days.filter((d) => {
        const day = typeof d === "string" ? weekdayOf(d) : undefined;
        return !day || !said.has(day);
      });
      if (invented.length === 0) return handler(request);
      return refuse(
        request,
        `Il manager non ha indicato questi giorni: ${[...new Set(invented.map(String))].join(", ")}. ` +
          "Non scegliere tu i giorni e non chiamare altri strumenti: chiedi al manager in quali giorni usare " +
          "ciascun modello (elencali con nome e orari) e aspetta la sua risposta.",
      );
    },
  });
}

const CHANGE_TOOL = "klokshift_change_proposal";

/** Il turno («Pranzo», «11:00») è stato scritto dal manager? Gli orari valgono anche come «alle 11». */
export function shiftWasSaid(shift: string, userText: string): boolean {
  const text = normalize(userText);
  const said = normalize(shift).trim();
  if (!said) return false;
  const time = said.match(/^(\d{1,2})[:.](\d{2})$/);
  if (!time) return text.includes(said);
  const [, hh, mm] = time;
  const h = String(Number(hh));
  return new RegExp(`\\b0?${h}[:.]${mm}\\b|\\b(alle|dalle|delle)\\s+(ore\\s+)?0?${h}\\b`).test(text);
}

/**
 * change_proposal: il turno va solo se il manager l'ha detto. Da «la bozza dell'11 gennaio»
 * il modello ricavava «11:00» e cercava la persona nel turno sbagliato.
 */
export function spokenShiftGuard(latestUserText: string) {
  return createMiddleware({
    name: "SpokenShiftGuard",
    wrapToolCall: async (request, handler) => {
      if (request.toolCall.name !== CHANGE_TOOL) return handler(request);
      const args = (request.toolCall.args ?? {}) as { changes?: { shift?: unknown }[] };
      if (!Array.isArray(args.changes)) return handler(request);
      const changes = args.changes.map((c) => {
        if (typeof c?.shift !== "string" || shiftWasSaid(c.shift, latestUserText)) return c;
        const { shift: _dropped, ...rest } = c;
        return rest;
      });
      return handler({ ...request, toolCall: { ...request.toolCall, args: { ...args, changes } } });
    },
  });
}

/** «Aggiungi un turno…», «sposta», «cancella», «pubblica»: cose che si fanno in Turni, non con una bozza. */
export function asksSingleShiftChange(text: string): boolean {
  const t = normalize(text);
  return /\b(aggiung\w*|spost\w*|cancell\w*|elimin\w*|pubblic\w*)\b/.test(t) && !/\b(prepar\w*|bozz\w*|modell\w*)\b/.test(t);
}

/**
 * Il modello usava propose_schedule (con un modello inventato) per «aggiungi un turno lunedì».
 * Non è una bozza della settimana: lo strumento non parte e il modello riceve cosa dire.
 */
export function singleShiftGuard(latestUserText: string) {
  const blocked = asksSingleShiftChange(latestUserText);
  return createMiddleware({
    name: "SingleShiftGuard",
    wrapToolCall: async (request, handler) => {
      if (!blocked || request.toolCall.name !== PROPOSE_TOOL) return handler(request);
      return refuse(
        request,
        "Il manager chiede di aggiungere, spostare, cancellare o pubblicare un turno: non si fa con una bozza. " +
          "Non chiamare altri strumenti: rispondigli in una frase che si fa in Turni, nella dashboard.",
      );
    },
  });
}

/** Una bozza per messaggio: dopo la prima, altre chiamate creerebbero solo versioni nuove della stessa. */
export function oneProposalPerTurn() {
  let done = false;
  return createMiddleware({
    name: "OneProposalPerTurn",
    wrapToolCall: async (request, handler) => {
      if (request.toolCall.name !== PROPOSE_TOOL) return handler(request);
      if (done) return refuse(request, "La bozza di questo messaggio è già pronta: rispondi al manager senza chiamare altri strumenti.");
      const result = await handler(request);
      if (!(ToolMessage.isInstance(result) && result.status === "error")) done = true;
      return result;
    },
  });
}

export interface CopilotAgentOptions {
  model: BaseChatModel;
  tools: StructuredToolInterface[];
  systemPrompt: string;
  logToolCall?: ToolCallLogger;
  /** Cosa ha scritto il manager in questa conversazione (storico e messaggio attuale): per i giorni dei modelli. */
  userTexts?: readonly string[];
  /** La sede della conversazione: corregge i venueId vuoti o inventati dal modello. */
  venueId?: string;
  /** Le sedi dell'utente (nome e id): per riconoscere «a Porto» nel messaggio. */
  venues?: VenueRef[];
  /** Oggi (AAAA-MM-GG, fuso italiano): la settimana da preparare non può essere passata. */
  today?: string;
}

export function createCopilotAgent({
  model,
  tools,
  systemPrompt,
  logToolCall = jsonToolCallLogger,
  userTexts = [],
  venueId,
  venues = [],
  today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(new Date()),
}: CopilotAgentOptions) {
  return createAgent({
    model,
    tools,
    systemPrompt,
    middleware: [
      // Prima di tutto: così anche il log mostra il venueId usato davvero.
      conversationVenue(venueId, venues, userTexts.at(-1) ?? ""),
      upcomingWeek(today, userTexts.at(-1) ?? ""),
      spokenDayGuard(today, userTexts.at(-1) ?? ""),
      // Fuori da toolResultToText (più in alto nell'elenco): riceve il risultato già in testo.
      dayPartFilter(userTexts.at(-1) ?? ""),
      singleShiftGuard(userTexts.at(-1) ?? ""),
      spokenShiftGuard(userTexts.at(-1) ?? ""),
      toolCallLogger(logToolCall),
      toolResultToText,
      templateDaysGuard(userTexts),
      oneProposalPerTurn(),
      // Oltre 8 chiamate ai tool in un messaggio l'agente si ferma: niente cicli infiniti.
      // Caso limite: se la nona chiamata arriva insieme a chiamate a tool diversi, il
      // middleware lancia un errore invece di fermarsi; l'endpoint (passo 4) lo trasforma
      // in un evento `error` comprensibile.
      toolCallLimitMiddleware({ runLimit: MAX_TOOL_CALLS, exitBehavior: "end" }),
    ],
  }).withConfig({ recursionLimit: RECURSION_LIMIT });
}
