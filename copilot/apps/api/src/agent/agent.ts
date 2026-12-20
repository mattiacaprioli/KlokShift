import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { recordError, tracer } from "@copilot/telemetry";
import { context, ROOT_CONTEXT, SpanKind, SpanStatusCode, trace, type Context } from "@opentelemetry/api";
import { AIMessage, createAgent, createMiddleware, ToolMessage, toolCallLimitMiddleware } from "langchain";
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

/** Il nome del modello per le tracce (ChatOllama, ChatMistralAI e i modelli finti dei test). */
export function modelNameOf(model: BaseChatModel): string {
  const name = (model as unknown as { model?: unknown }).model;
  return typeof name === "string" ? name : model._llmType();
}

/**
 * Le tracce del giro dell'agente (OpenTelemetry, convenzioni gen_ai): uno span per ogni
 * chiamata al modello (tempi e token) e uno per ogni strumento (nome ed esito). Il genitore
 * è la risposta (`copilot.reply`, in stream.ts): si passa a mano perché l'agente gira dentro
 * un generatore, dove il contesto attivo non arriva da solo. Niente testo, niente argomenti.
 */
export function tracing(parent: Context, modelName: string) {
  return createMiddleware({
    name: "Tracing",
    wrapModelCall: async (request, handler) => {
      const span = tracer().startSpan(
        `chat ${modelName}`,
        { kind: SpanKind.CLIENT, attributes: { "gen_ai.operation.name": "chat", "gen_ai.request.model": modelName } },
        parent,
      );
      try {
        const response = await context.with(trace.setSpan(parent, span), () => handler(request));
        if (AIMessage.isInstance(response)) {
          const usage = response.usage_metadata;
          if (usage) {
            span.setAttribute("gen_ai.usage.input_tokens", usage.input_tokens);
            span.setAttribute("gen_ai.usage.output_tokens", usage.output_tokens);
          }
          span.setAttribute("copilot.tool_calls", response.tool_calls?.length ?? 0);
        }
        return response;
      } catch (err) {
        recordError(span, err);
        throw err;
      } finally {
        span.end();
      }
    },
    wrapToolCall: async (request, handler) => {
      const name = request.toolCall.name;
      const span = tracer().startSpan(
        `execute_tool ${name}`,
        { kind: SpanKind.INTERNAL, attributes: { "gen_ai.operation.name": "execute_tool", "gen_ai.tool.name": name } },
        parent,
      );
      try {
        const result = await context.with(trace.setSpan(parent, span), () => handler(request));
        // Un rifiuto (guardia o server MCP) non è un errore del programma, ma va visto.
        const failed = ToolMessage.isInstance(result) && result.status === "error";
        span.setAttribute("copilot.tool.ok", !failed);
        if (failed) span.setStatus({ code: SpanStatusCode.ERROR });
        return result;
      } catch (err) {
        span.setAttribute("copilot.tool.ok", false);
        recordError(span, err);
        throw err;
      } finally {
        span.end();
      }
    },
  });
}

/** Le letture: si possono ripetere senza effetti. Le scritture (bozze) mai. */
const READ_TOOL = /^klokshift_(list|get|find)_/;
const TIMEOUT = /timed? ?out|timeout|ETIMEDOUT/i;

/** Lo strumento non ha risposto in tempo (MCP: «Request timed out», o un errore con quella causa). */
export function isTimeout(failure: unknown): boolean {
  if (ToolMessage.isInstance(failure)) return failure.status === "error" && TIMEOUT.test(String(failure.content));
  if (!(failure instanceof Error)) return false;
  return TIMEOUT.test(failure.message) || (failure.cause !== undefined && isTimeout(failure.cause));
}

const READ_TIMEOUT =
  "Lo strumento non ha risposto in tempo, neanche al secondo tentativo. Di' al manager che in questo momento non riesci a leggere i dati e di riprovare tra poco. Non rispondere a memoria.";
const WRITE_TIMEOUT =
  "La bozza non ha risposto in tempo: potrebbe essere stata creata lo stesso. Di' al manager di controllare in «Bozze dei turni» prima di chiederla di nuovo.";

/**
 * Timeout di 10 s per strumento con un nuovo tentativo (specifica §15): una lettura che
 * non risponde in tempo si ripete una volta. Le scritture no: se la prima bozza fosse
 * arrivata, la seconda la sostituirebbe. Un timeout che resta diventa un errore dello
 * strumento, che il modello spiega: senza, l'eccezione usciva dal middleware e la
 * risposta intera finiva in «Qualcosa è andato storto».
 */
export function retryReadsOnTimeout() {
  return createMiddleware({
    name: "RetryOnTimeout",
    wrapToolCall: async (request, handler) => {
      const read = READ_TOOL.test(request.toolCall.name);
      const giveUp = () =>
        new ToolMessage({
          content: read ? READ_TIMEOUT : WRITE_TIMEOUT,
          tool_call_id: request.toolCall.id ?? "",
          name: request.toolCall.name,
          status: "error",
        });
      const attempt = async () => {
        try {
          const result = await handler(request);
          return isTimeout(result) ? null : result;
        } catch (err) {
          if (!isTimeout(err)) throw err;
          return null;
        }
      };
      const first = await attempt();
      if (first) return first;
      if (!read) return giveUp();
      // Nello span dello strumento (tracing, più in alto): si vede che c'è stato un secondo tentativo.
      trace.getActiveSpan()?.addEvent("copilot.tool_retry");
      console.warn(JSON.stringify({ event: "copilot.tool_retry", tool: request.toolCall.name }));
      return (await attempt()) ?? giveUp();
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
  /** Lo span della risposta: modello e strumenti diventano suoi figli nelle tracce. */
  traceContext?: Context;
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
  traceContext = ROOT_CONTEXT,
}: CopilotAgentOptions) {
  return createAgent({
    model,
    tools,
    systemPrompt,
    middleware: [
      // Il più esterno: misura tutto, anche i rifiuti delle guardie qui sotto.
      tracing(traceContext, modelNameOf(model)),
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
      // Il più interno: ripete solo la chiamata al server MCP, non le guardie qui sopra.
      retryReadsOnTimeout(),
      // Oltre 8 chiamate ai tool in un messaggio l'agente si ferma: niente cicli infiniti.
      // Caso limite: se la nona chiamata arriva insieme a chiamate a tool diversi, il
      // middleware lancia un errore invece di fermarsi; l'endpoint (passo 4) lo trasforma
      // in un evento `error` comprensibile.
      toolCallLimitMiddleware({ runLimit: MAX_TOOL_CALLS, exitBehavior: "end" }),
    ],
  }).withConfig({ recursionLimit: RECURSION_LIMIT });
}
