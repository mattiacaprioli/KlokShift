import { randomUUID } from "node:crypto";
import type { SseEvent } from "@copilot/contracts";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { recordError, tracer } from "@copilot/telemetry";
import { context, trace, type Context } from "@opentelemetry/api";
import { AIMessage, AIMessageChunk, HumanMessage, ToolMessage } from "langchain";
import { createCopilotAgent, jsonToolCallLogger, modelNameOf, type ToolCallLogger } from "./agent.js";
import type { VenueRef } from "./venue.js";
import type { KlokshiftTools } from "./mcp-tools.js";
import { buildSystemPrompt } from "./prompt.js";
import { polishAnswer } from "./format.js";

// Trasforma una risposta dell'agente nella sequenza di eventi SSE che legge la dashboard
// (packages/contracts): meta → tool_start/tool_end → token… → done, oppure error → done.

const MODEL_NODE = "model_request";
const TOOLS_NODE = "tools";

/** Cosa vede il manager mentre il Copilot lavora. */
const TOOL_LABELS: Record<string, string> = {
  klokshift_list_venues: "Guardo le sedi",
  klokshift_list_shifts: "Controllo i turni",
  klokshift_get_shift: "Apro il turno",
  klokshift_list_staff: "Guardo il team",
  klokshift_list_absences: "Controllo le assenze",
  klokshift_get_worked_hours: "Calcolo le ore",
  klokshift_propose_schedule: "Preparo la bozza dei turni",
  klokshift_list_shift_templates: "Leggo i modelli di turno",
  klokshift_list_week_templates: "Leggo i modelli di settimana",
  klokshift_change_proposal: "Cambio la bozza",
  klokshift_find_replacements: "Cerco chi può sostituire",
};

const PROPOSE_TOOL = "klokshift_propose_schedule";
const CHANGE_TOOL = "klokshift_change_proposal";
const TEMPLATES_TOOL = "klokshift_list_shift_templates";
const REPLACEMENTS_TOOL = "klokshift_find_replacements";

/** Dal risultato di propose_schedule all'evento `proposal` (null se non ha creato una bozza). */
export function proposalEventOf(content: unknown): SseEvent | null {
  if (typeof content !== "string") return null;
  try {
    const data = JSON.parse(content) as { proposalId?: unknown; covered?: unknown; uncoveredPositions?: unknown };
    if (typeof data.proposalId !== "string") return null;
    const covered = Number(data.covered ?? 0);
    const uncovered = Number(data.uncoveredPositions ?? 0);
    const summary =
      `${covered} ${covered === 1 ? "posto coperto" : "posti coperti"}` +
      (uncovered > 0 ? `, ${uncovered} ${uncovered === 1 ? "scoperto" : "scoperti"}` : "");
    return { type: "proposal", proposalId: data.proposalId, summary };
  } catch {
    return null;
  }
}

interface ProposalResult {
  proposalId?: unknown;
  weekStart?: string;
  newShifts?: number;
  covered?: number;
  uncoveredPositions?: number;
  warnings?: number;
  skipped?: string[];
  uncovered?: { role: string | null; missing: number; reason: string }[];
}

const DAY_MS = 86_400_000;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * La risposta alla bozza creata, scritta dal codice e non dal modello. Dopo la bozza un
 * modello piccolo continuava: altre chiamate (un «modello barman» inventato), id, elenchi
 * lunghissimi, perfino il testo di un rifiuto girato al manager. I numeri sono già tutti
 * nel risultato dello strumento: qui diventano poche righe, sempre uguali e sempre vere.
 */
export function proposalReplyOf(content: unknown): string | null {
  if (typeof content !== "string") return null;
  let data: ProposalResult;
  try {
    data = JSON.parse(content) as ProposalResult;
  } catch {
    return null;
  }
  if (typeof data.proposalId !== "string") return null;

  const lines: string[] = [];
  if (data.weekStart) {
    const end = new Date(Date.parse(`${data.weekStart}T00:00:00Z`) + 6 * DAY_MS).toISOString().slice(0, 10);
    lines.push(`Ho preparato la bozza dei turni dal ${data.weekStart} al ${end}.`, "");
  } else {
    lines.push("Ho preparato la bozza dei turni.", "");
  }
  if (data.newShifts) lines.push(`- **Turni nuovi**: ${data.newShifts}, nascono in bozza quando approvi`);
  lines.push(`- **Posti coperti**: ${data.covered ?? 0}`);

  // Posti scoperti raggruppati per ruolo e motivo: «5 da Barman: nessuno ha il ruolo».
  const groups = new Map<string, { role: string | null; reason: string; missing: number }>();
  for (const u of data.uncovered ?? []) {
    const key = `${u.role ?? ""}|${u.reason}`;
    const g = groups.get(key) ?? { role: u.role, reason: u.reason, missing: 0 };
    g.missing += u.missing;
    groups.set(key, g);
  }
  if ((data.uncoveredPositions ?? 0) > 0) {
    lines.push(`- **Posti scoperti**: ${data.uncoveredPositions}`);
    for (const g of [...groups.values()].sort((a, b) => b.missing - a.missing).slice(0, 3)) {
      lines.push(`- ${plural(g.missing, "posto", "posti")}${g.role ? ` da ${g.role}` : ""}: ${g.reason.charAt(0).toLowerCase()}${g.reason.slice(1)}`);
    }
  }
  if (data.warnings) lines.push(`- **Avvisi da controllare**: ${data.warnings}`);
  for (const skipped of data.skipped ?? []) lines.push(`- Saltato: ${skipped}`);
  lines.push("", "I turni non cambiano finché non la approvi: aprila qui sotto, togli quello che non ti convince e approva.");
  return lines.join("\n");
}

/** La risposta alla bozza cambiata dalla chat: cosa è cambiato, i numeri, gli avvisi. Scritta dal codice. */
export function changeReplyOf(content: unknown): string | null {
  if (typeof content !== "string") return null;
  let data: { proposalId?: unknown; changes?: string[]; covered?: number; uncoveredPositions?: number; warnings?: string[] };
  try {
    data = JSON.parse(content);
  } catch {
    return null;
  }
  if (typeof data.proposalId !== "string" || !Array.isArray(data.changes)) return null;
  const lines = ["Ho cambiato la bozza:", "", ...data.changes.map((c) => `- ${c}`), ""];
  lines.push(`- **Posti coperti**: ${data.covered ?? 0}`);
  if ((data.uncoveredPositions ?? 0) > 0) lines.push(`- **Posti scoperti**: ${data.uncoveredPositions}`);
  for (const w of data.warnings ?? []) lines.push(`- **Avviso**: ${w}`);
  lines.push("", "È una nuova versione della bozza: niente cambia finché non la approvi.");
  return lines.join("\n");
}

interface ReplacementsResult {
  shift?: string;
  published?: boolean;
  role?: string | null;
  replacing?: string | null;
  candidates?: { name: string; weekHours: string; contractHours: string | null; warnings: string[] }[];
  unavailable?: { name: string; reason: string }[];
}

/**
 * La risposta a «chi può sostituire…» (US-09), scritta dal codice come quella della bozza:
 * il modello piccolo ricopiava la nota per sé («di' al manager i motivi di unavailable») e
 * aggiungeva dettagli inventati. Qui: i candidati nell'ordine, chi non può e perché, come fare.
 */
export function replacementsReplyOf(content: unknown): string | null {
  if (typeof content !== "string") return null;
  let data: ReplacementsResult;
  try {
    data = JSON.parse(content) as ReplacementsResult;
  } catch {
    return null;
  }
  if (typeof data.shift !== "string" || !Array.isArray(data.candidates)) return null;
  const what = `${data.replacing ? `sostituire ${data.replacing}` : "coprire il posto"} · ${data.shift}${data.role ? ` (${data.role})` : ""}`;
  const unavailable = (data.unavailable ?? []).map((u) => `- ${u.name}: ${u.reason.startsWith(`${u.name} `) ? u.reason.slice(u.name.length + 1) : u.reason}`);
  if (data.candidates.length === 0) {
    return [`Per ${what} non trovo nessuno che rispetti le regole della sede.`, ...(unavailable.length > 0 ? ["", ...unavailable] : [])].join("\n");
  }
  const lines = [`Per ${what} possono:`, ""];
  data.candidates.forEach((c, i) => {
    const hours = c.contractHours ? `${c.weekHours} su ${c.contractHours} di contratto questa settimana` : `${c.weekHours} questa settimana`;
    lines.push(`${i + 1}. **${c.name}** · ${hours}${c.warnings.length > 0 ? `. Avviso: ${c.warnings.join(" ")}` : ""}`);
  });
  if (unavailable.length > 0) lines.push("", "Non possono:", ...unavailable);
  lines.push(
    "",
    data.published
      ? "Il turno è pubblicato: la sostituzione la fai in Turni, aprendo il turno. Chi entra riceve la notifica."
      : "Il turno è in bozza: la sostituzione la fai in Turni, aprendo il turno.",
  );
  return lines.join("\n");
}

/**
 * I modelli di turno letti, e il modello non ha scritto niente (succede a qwen3:8b con
 * «crea i turni dai modelli»): la domanda giusta da fare al manager la scrive il codice.
 */
export function templatesReplyOf(content: unknown): string | null {
  if (typeof content !== "string") return null;
  let data: { templates?: { name?: string; startTime?: string; endTime?: string }[] };
  try {
    data = JSON.parse(content);
  } catch {
    return null;
  }
  const templates = (data.templates ?? []).filter((t) => typeof t.name === "string");
  if (templates.length === 0) return "La sede non ha modelli di turno: si creano dalla dashboard, in Turni.";
  return [
    "Per creare i turni dai modelli mi servono i giorni. I modelli della sede sono:",
    "",
    ...templates.map((t) => `- **${t.name}**${t.startTime && t.endTime ? ` ${t.startTime}–${t.endTime}` : ""}`),
    "",
    "In quali giorni vuoi usare ciascuno?",
  ].join("\n");
}

/**
 * Il messaggio che il limite dei tool inietta (langchain, toolCallLimit). Solo questo vuol dire
 * «troppe ricerche»: uno strumento che rifiuta (giorni inventati, permesso mancante) è un
 * errore normale, a cui il modello risponde.
 */
const isToolLimitMessage = (m: unknown) =>
  ToolMessage.isInstance(m) && m.status === "error" && String(m.content).startsWith("Tool call limit exceeded");

export const ERRORS = {
  mcp_unavailable: "Non riesco a leggere i dati di KlokShift in questo momento. Riprova tra poco.",
  too_many_steps: "La domanda richiede troppe ricerche insieme. Prova a chiederla in modo più preciso.",
  internal_error: "Qualcosa è andato storto. Riprova tra poco.",
  empty: "Non sono riuscito a scrivere una risposta. Riprova a chiederla in un altro modo.",
} as const;

/** Quando il modello risponde a memoria anche al secondo tentativo. */
export const SCOPE_REPLY =
  "Su questo non ho dati di KlokShift, quindi non rispondo per non sbagliare. Posso aiutarti con turni, team, assenze, ore e bozze dei turni delle tue sedi: per esempio «Chi lavora sabato?» o «Prepara i turni della prossima settimana».";

/** Il secondo tentativo: la domanda resta quella, si ricorda solo come rispondere. */
const RETRY_HINT =
  "Per rispondere alla mia domanda leggi ADESSO i dati con lo strumento giusto (se mi riferisco a qualcosa detto prima, usa quello), poi rispondimi in italiano. Non rispondere a memoria e non lasciare la risposta vuota.";

// Le parole dei dati di KlokShift: una risposta che le usa deve venire da uno strumento.
const DATA_WORDS = /\b(turn[oi]|or[ae]|assen\w*|feri[ae]|team|dipendent\w*|sed[ei]|lavor\w*|bozz[ae]|ruol[oi]|post[oi]|pianificat\w*)\b/i;

/**
 * Una risposta data SENZA aver chiamato nessuno strumento in questo turno, che però
 * parla di turni, team, assenze o ore: viene dalla memoria del modello (o dalle sue
 * risposte precedenti), non dai dati. Una domanda di chiarimento («Di quale sede
 * parli?») è ammessa.
 */
export function isUngroundedAnswer(text: string): boolean {
  const trimmed = text.trim();
  return DATA_WORDS.test(trimmed) && !trimmed.endsWith("?");
}

export interface HistoryMessage {
  role: "user" | "assistant";
  content: string;
}

export interface CopilotInput {
  conversationId: string;
  venueId: string;
  /** I messaggi precedenti, dal più vecchio. Senza la domanda nuova. */
  history: HistoryMessage[];
  text: string;
  token: string;
  signal: AbortSignal;
}

export interface CopilotDeps {
  model: BaseChatModel;
  openTools(token: string): Promise<KlokshiftTools>;
  now?(): Date;
  logToolCall?: ToolCallLogger;
}

/** list_venues chiamato dal codice, fuori dal giro del modello. Senza risposta: nessuna sede nota. */
async function readVenues(tools: KlokshiftTools["tools"]): Promise<VenueRef[]> {
  const tool = tools.find((t) => t.name === "klokshift_list_venues");
  if (!tool) return [];
  try {
    const raw: unknown = await tool.invoke({});
    const text =
      typeof raw === "string"
        ? raw
        : Array.isArray(raw)
          ? raw.map((b) => (typeof b === "string" ? b : ((b as { text?: string })?.text ?? ""))).join("")
          : "";
    const data = JSON.parse(text) as { venues?: { id?: unknown; name?: unknown }[] };
    return (data.venues ?? []).flatMap((v) => (typeof v.id === "string" && typeof v.name === "string" ? [{ id: v.id, name: v.name }] : []));
  } catch {
    return [];
  }
}

/** Com'è finita una risposta, per le tracce. */
type ReplyOutcome =
  | "answered"
  | "proposal"
  | "templates"
  | "replacements"
  | "out_of_scope"
  | "empty"
  | "too_many_steps"
  | "mcp_unavailable"
  | "internal_error"
  | "aborted";

/**
 * Una risposta del Copilot, con la sua traccia: lo span `copilot.reply` (esito, secondo
 * tentativo, quante chiamate agli strumenti) e sotto modello e strumenti (agent.ts).
 * Lo span si chiude anche se il manager chiude la chat a metà.
 */
export async function* streamCopilotReply(input: CopilotInput, deps: CopilotDeps): AsyncGenerator<SseEvent> {
  const span = tracer().startSpan("copilot.reply", {
    attributes: {
      "gen_ai.conversation.id": input.conversationId,
      "copilot.venue_id": input.venueId,
      "copilot.history_messages": input.history.length,
      "gen_ai.request.model": modelNameOf(deps.model),
    },
  });
  const trail = { outcome: "aborted" as ReplyOutcome, retry: false, toolCalls: 0 };
  try {
    yield* reply(input, deps, trace.setSpan(context.active(), span), trail);
  } finally {
    span.setAttributes({ "copilot.outcome": trail.outcome, "copilot.retry": trail.retry, "copilot.tool_calls": trail.toolCalls });
    span.end();
  }
}

async function* reply(
  input: CopilotInput,
  deps: CopilotDeps,
  traceContext: Context,
  trail: { outcome: ReplyOutcome; retry: boolean; toolCalls: number },
): AsyncGenerator<SseEvent> {
  yield { type: "meta", conversationId: input.conversationId, messageId: randomUUID() };

  let session: KlokshiftTools;
  try {
    session = await context.with(traceContext, () => deps.openTools(input.token));
  } catch (err) {
    console.error(err);
    recordError(trace.getSpan(traceContext)!, err);
    trail.outcome = "mcp_unavailable";
    yield { type: "error", code: "mcp_unavailable", message: ERRORS.mcp_unavailable };
    yield { type: "done" };
    return;
  }
  // Le sedi dell'utente, lette una volta dal server MCP: vanno nel prompt (niente id da
  // cercare) e servono a riconoscere «a Porto» nel messaggio.
  const venues = await context.with(traceContext, () => readVenues(session.tools));

  // Il testo di ogni passaggio del modello si tiene da parte finché il passaggio finisce:
  // - se il passaggio chiama strumenti, quel testo era narrazione («vado a controllare…»): si scarta;
  // - se no, è la risposta finale e si manda. Prima, però, la regola di grounding (nel codice,
  //   non solo nel prompt): se in tutto il turno non è stato chiamato nessuno strumento e la
  //   risposta parla di dati, al suo posto va un errore.
  // Il prezzo: la risposta finale arriva tutta insieme; intanto si vedono le etichette dei tool.
  let toolCalled = false;
  let held = "";
  /** Com'è finito un tentativo: con una risposta, oppure senza (vuota o non basata sui dati). */
  let outcome = "empty" as "answered" | "empty" | "ungrounded";
  /** L'ultimo risultato di list_shift_templates: serve se il modello poi non scrive niente. */
  let lastTemplates: unknown = null;
  let lastTry = false;
  function* finalAnswer(): Generator<SseEvent> {
    const text = held.trim();
    held = "";
    if (!text) return;
    if (!toolCalled && isUngroundedAnswer(text)) {
      console.warn(JSON.stringify({ event: "copilot.ungrounded_answer", conversationId: input.conversationId, chars: text.length, retry: !lastTry }));
      outcome = "ungrounded";
      return;
    }
    outcome = "answered";
    yield { type: "token", text: polishAnswer(text, deps.now?.() ?? new Date()) };
  }
  const log = deps.logToolCall ?? jsonToolCallLogger;
  const now = deps.now?.() ?? new Date();

  /** Un giro dell'agente. true = il turno è chiuso (bozza creata o limite dei tool). */
  async function* attempt(hint: string | null): AsyncGenerator<SseEvent, boolean> {
    const agent = createCopilotAgent({
      model: deps.model,
      tools: session.tools,
      systemPrompt: buildSystemPrompt(now, { venueId: input.venueId, venues }),
      logToolCall: (entry) => log({ ...entry, conversationId: input.conversationId }),
      userTexts: [...input.history.filter((m) => m.role === "user").map((m) => m.content), input.text],
      venueId: input.venueId,
      venues,
      today: new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(now),
      traceContext,
    });
    const stream = await agent.stream(
      {
        messages: [
          ...input.history.map((m) => (m.role === "user" ? new HumanMessage(m.content) : new AIMessage(m.content))),
          new HumanMessage(input.text),
          ...(hint ? [new HumanMessage(hint)] : []),
        ],
      },
      { streamMode: ["messages", "updates"], signal: input.signal },
    );

    for await (const [mode, chunk] of stream as AsyncIterable<[string, unknown]>) {
      if (mode === "messages") {
        // Il testo che il modello scrive, pezzo per pezzo. Non i messaggi che chiamano tool.
        const [message, meta] = chunk as [unknown, { langgraph_node?: string }];
        if (meta.langgraph_node !== MODEL_NODE) continue;
        if (!AIMessageChunk.isInstance(message) && !AIMessage.isInstance(message)) continue;
        if ((message.tool_calls?.length ?? 0) > 0) continue;
        if (typeof message.content === "string") held += message.content;
        continue;
      }

      // mode === "updates": cosa ha fatto ogni passaggio dell'agente.
      for (const [node, update] of Object.entries(chunk as Record<string, { messages?: unknown[] } | null>)) {
        const messages = update?.messages ?? [];
        if (node === MODEL_NODE) {
          for (const m of messages) {
            if (!AIMessage.isInstance(m)) continue;
            const calls = m.tool_calls ?? [];
            if (calls.length === 0) {
              yield* finalAnswer(); // passaggio finito senza strumenti: è la risposta
              continue;
            }
            toolCalled = true;
            trail.toolCalls += calls.length;
            held = ""; // narrazione di un passaggio con strumenti: non si mostra
            for (const call of calls) {
              yield { type: "tool_start", tool: call.name, label: TOOL_LABELS[call.name] ?? "Cerco nei dati" };
            }
          }
        } else if (node === TOOLS_NODE) {
          for (const m of messages) {
            if (!ToolMessage.isInstance(m)) continue;
            yield { type: "tool_end", tool: m.name ?? "", ok: m.status !== "error" };
            if (m.name === TEMPLATES_TOOL && m.status !== "error") lastTemplates = m.content;
            // Chi può sostituire: la risposta la scrive il codice, il turno finisce qui.
            if (m.name === REPLACEMENTS_TOOL && m.status !== "error") {
              const reply = replacementsReplyOf(m.content);
              if (reply) {
                yield { type: "token", text: polishAnswer(reply, now) };
                trail.outcome = "replacements";
                return true;
              }
            }
            // La bozza creata: la dashboard ci appoggia il riquadro per approvarla, la risposta
            // la scrive il codice e il turno finisce qui (il modello non aggiunge altro).
            if ((m.name === PROPOSE_TOOL || m.name === CHANGE_TOOL) && m.status !== "error") {
              const proposal = proposalEventOf(m.content);
              const reply = m.name === CHANGE_TOOL ? changeReplyOf(m.content) : proposalReplyOf(m.content);
              if (proposal && reply) {
                yield proposal;
                yield { type: "token", text: polishAnswer(reply, now) };
                trail.outcome = "proposal";
                return true; // niente altre chiamate
              }
            }
          }
        } else if (node.startsWith("ToolCallLimitMiddleware") && messages.some(isToolLimitMessage)) {
          // Il limite dei tool è scattato (8 chiamate): lo diciamo in modo comprensibile.
          yield { type: "error", code: "too_many_steps", message: ERRORS.too_many_steps };
          trail.outcome = "too_many_steps";
          return true;
        }
      }
    }
    yield* finalAnswer(); // testo rimasto senza la chiusura del passaggio (non dovrebbe succedere)
    return false;
  }

  try {
    // Un secondo tentativo, uno solo, quando il modello risponde a memoria o non scrive niente
    // (succede con i modelli piccoli, soprattutto nelle domande di seguito: «e domenica?»).
    let closed = yield* attempt(null);
    const templatesReply = !closed && outcome === "empty" ? templatesReplyOf(lastTemplates) : null;
    if (templatesReply) {
      outcome = "answered";
      trail.outcome = "templates";
      yield { type: "token", text: polishAnswer(templatesReply, now) };
    }
    if (!closed && outcome !== "answered") {
      lastTry = true;
      trail.retry = true;
      outcome = "empty";
      closed = yield* attempt(RETRY_HINT);
    }
    // Ancora a memoria dopo il secondo tentativo: spesso è una domanda fuori ambito (US-05).
    // Niente errore: si dice cosa sa fare il Copilot, senza nessun dato.
    if (!closed && outcome === "answered" && trail.outcome !== "templates") trail.outcome = "answered";
    if (!closed && outcome === "ungrounded") {
      trail.outcome = "out_of_scope";
      yield { type: "token", text: SCOPE_REPLY };
    }
    if (!closed && outcome === "empty") {
      trail.outcome = "empty";
      yield { type: "error", code: "internal_error", message: ERRORS.empty };
    }
    yield { type: "done" };
  } catch (err) {
    if (input.signal.aborted) return; // il manager ha chiuso la chat: nessuno ascolta più
    console.error(err);
    recordError(trace.getSpan(traceContext)!, err);
    const tooMany = err instanceof Error && /tool call|recursion/i.test(err.message);
    trail.outcome = tooMany ? "too_many_steps" : "internal_error";
    yield tooMany
      ? { type: "error", code: "too_many_steps", message: ERRORS.too_many_steps }
      : { type: "error", code: "internal_error", message: ERRORS.internal_error };
    yield { type: "done" };
  } finally {
    await session.close();
  }
}
