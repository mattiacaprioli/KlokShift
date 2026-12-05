import type { CopilotMessage, MessageRole } from "./api";
import type { SseEvent } from "./contracts";

// Lo stato della chat come riduttore puro: ogni evento del server diventa un
// cambiamento prevedibile, e si prova senza browser (tests/unit/copilotChatState).

export type ChatMessageStatus = "streaming" | "complete" | "error" | "aborted";

export type ChatMessage = {
  id: string;
  role: MessageRole;
  content: string;
  status: ChatMessageStatus;
  /** Perché la risposta non è arrivata: lo legge il manager. */
  error?: string;
};

export type ChatState = {
  messages: ChatMessage[];
  /** Cosa sta facendo il Copilot adesso («Controllo i turni»); null se scrive o è fermo. */
  activity: string | null;
  busy: boolean;
};

export type ChatAction =
  | { type: "reset" }
  | { type: "load"; messages: CopilotMessage[] }
  | { type: "send"; text: string; userId: string; assistantId: string }
  | { type: "event"; event: SseEvent }
  /** Lo stream è finito: se manca il `done`, la risposta si è interrotta. */
  | { type: "ended" }
  | { type: "stopped" }
  | { type: "failed"; message: string };

export const initialChatState: ChatState = { messages: [], activity: null, busy: false };

export const STOPPED_LABEL = "Risposta interrotta.";
export const CUT_LABEL = "La risposta si è interrotta. Riprova.";

/** Le risposte salvate a metà si mostrano con il loro motivo. */
function fromStored(m: CopilotMessage): ChatMessage {
  if (m.status === "aborted") return { ...m, error: STOPPED_LABEL };
  if (m.status === "error") return { ...m, error: m.content ? CUT_LABEL : "Il Copilot non ha potuto rispondere." };
  return { id: m.id, role: m.role, content: m.content, status: m.status };
}

/** Cambia solo la risposta in corso (l'ultima, se sta ancora arrivando). */
function updateStreaming(state: ChatState, change: (m: ChatMessage) => ChatMessage): ChatMessage[] {
  const last = state.messages.at(-1);
  if (!last || last.role !== "assistant" || last.status !== "streaming") return state.messages;
  return [...state.messages.slice(0, -1), change(last)];
}

export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case "reset":
      return initialChatState;

    case "load":
      return { ...initialChatState, messages: action.messages.map(fromStored) };

    case "send":
      return {
        busy: true,
        activity: null,
        messages: [
          ...state.messages,
          { id: action.userId, role: "user", content: action.text, status: "complete" },
          { id: action.assistantId, role: "assistant", content: "", status: "streaming" },
        ],
      };

    case "event": {
      const event = action.event;
      switch (event.type) {
        case "token":
          return { ...state, activity: null, messages: updateStreaming(state, (m) => ({ ...m, content: m.content + event.text })) };
        case "tool_start":
          return { ...state, activity: event.label };
        case "error":
          return { ...state, activity: null, messages: updateStreaming(state, (m) => ({ ...m, status: "error", error: event.message })) };
        case "done":
          return { busy: false, activity: null, messages: updateStreaming(state, (m) => ({ ...m, status: "complete" })) };
        default:
          // meta, tool_end, sources, proposal: per ora niente da mostrare.
          return state;
      }
    }

    case "ended":
      return { busy: false, activity: null, messages: updateStreaming(state, (m) => ({ ...m, status: "error", error: CUT_LABEL })) };

    case "stopped":
      return { busy: false, activity: null, messages: updateStreaming(state, (m) => ({ ...m, status: "aborted", error: STOPPED_LABEL })) };

    case "failed":
      return { busy: false, activity: null, messages: updateStreaming(state, (m) => ({ ...m, status: "error", error: action.message })) };
  }
}
