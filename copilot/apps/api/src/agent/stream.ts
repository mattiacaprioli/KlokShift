import { randomUUID } from "node:crypto";
import type { SseEvent } from "@copilot/contracts";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { AIMessage, AIMessageChunk, HumanMessage, ToolMessage } from "langchain";
import { createCopilotAgent, jsonToolCallLogger, type ToolCallLogger } from "./agent.js";
import type { KlokshiftTools } from "./mcp-tools.js";
import { buildSystemPrompt } from "./prompt.js";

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
};

export const ERRORS = {
  mcp_unavailable: "Non riesco a leggere i dati di KlokShift in questo momento. Riprova tra poco.",
  too_many_steps: "La domanda richiede troppe ricerche insieme. Prova a chiederla in modo più preciso.",
  internal_error: "Qualcosa è andato storto. Riprova tra poco.",
  ungrounded: "Per questa domanda non ho letto i dati di KlokShift, quindi non rispondo per non sbagliare. Riprova a chiederla.",
} as const;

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

export async function* streamCopilotReply(input: CopilotInput, deps: CopilotDeps): AsyncGenerator<SseEvent> {
  yield { type: "meta", conversationId: input.conversationId, messageId: randomUUID() };

  let session: KlokshiftTools;
  try {
    session = await deps.openTools(input.token);
  } catch (err) {
    console.error(err);
    yield { type: "error", code: "mcp_unavailable", message: ERRORS.mcp_unavailable };
    yield { type: "done" };
    return;
  }

  // Regola di grounding, nel codice e non solo nel prompt: finché in questo turno non è
  // stato chiamato uno strumento, il testo del modello si tiene da parte.
  // - arriva uno strumento → quel testo era narrazione («vado a controllare…»): si scarta;
  // - non arriva → alla fine si decide: risposta sui dati = errore, altro = si manda.
  let toolCalled = false;
  let held = "";
  const log = deps.logToolCall ?? jsonToolCallLogger;

  try {
    const agent = createCopilotAgent({
      model: deps.model,
      tools: session.tools,
      systemPrompt: buildSystemPrompt(deps.now?.() ?? new Date(), { venueId: input.venueId }),
      logToolCall: (entry) => log({ ...entry, conversationId: input.conversationId }),
    });
    const stream = await agent.stream(
      {
        messages: [
          ...input.history.map((m) => (m.role === "user" ? new HumanMessage(m.content) : new AIMessage(m.content))),
          new HumanMessage(input.text),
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
        if (typeof message.content !== "string" || !message.content) continue;
        if (toolCalled) yield { type: "token", text: message.content };
        else held += message.content;
        continue;
      }

      // mode === "updates": cosa ha fatto ogni passaggio dell'agente.
      for (const [node, update] of Object.entries(chunk as Record<string, { messages?: unknown[] } | null>)) {
        const messages = update?.messages ?? [];
        if (node === MODEL_NODE) {
          for (const m of messages) {
            if (!AIMessage.isInstance(m)) continue;
            for (const call of m.tool_calls ?? []) {
              if (!toolCalled) {
                toolCalled = true;
                held = "";
              }
              yield { type: "tool_start", tool: call.name, label: TOOL_LABELS[call.name] ?? "Cerco nei dati" };
            }
          }
        } else if (node === TOOLS_NODE) {
          for (const m of messages) {
            if (ToolMessage.isInstance(m)) yield { type: "tool_end", tool: m.name ?? "", ok: m.status !== "error" };
          }
        } else if (node.startsWith("ToolCallLimitMiddleware") && messages.some((m) => ToolMessage.isInstance(m) && m.status === "error")) {
          // Il limite dei tool è scattato (8 chiamate): lo diciamo in modo comprensibile.
          yield { type: "error", code: "too_many_steps", message: ERRORS.too_many_steps };
        }
      }
    }

    if (!toolCalled && held) {
      if (isUngroundedAnswer(held)) {
        console.warn(JSON.stringify({ event: "copilot.ungrounded_answer", conversationId: input.conversationId, chars: held.length }));
        yield { type: "error", code: "ungrounded", message: ERRORS.ungrounded };
      } else {
        yield { type: "token", text: held };
      }
    }
    yield { type: "done" };
  } catch (err) {
    if (input.signal.aborted) return; // il manager ha chiuso la chat: nessuno ascolta più
    console.error(err);
    const tooMany = err instanceof Error && /tool call|recursion/i.test(err.message);
    yield tooMany
      ? { type: "error", code: "too_many_steps", message: ERRORS.too_many_steps }
      : { type: "error", code: "internal_error", message: ERRORS.internal_error };
    yield { type: "done" };
  } finally {
    await session.close();
  }
}
