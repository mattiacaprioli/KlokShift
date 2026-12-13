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
  /** La bozza dei turni preparata in questa risposta, da aprire e decidere. */
  proposal?: { id: string; summary: string };
};

export type ChatState = {
  messages: ChatMessage[];
  /** Cosa sta facendo il Copilot adesso («Controllo i turni»); null se scrive o è fermo. */
  activity: string | null;
  busy: boolean;
  /** La sede della conversazione: dallo storico, o scelta per la chat nuova. */
  venueId: string | null;
  /** Sto caricando lo storico di una conversazione esistente. */
  loading: boolean;
  loadError: unknown;
};

export type ChatAction =
  | { type: "reset" }
  | { type: "opening" }
  | { type: "loaded"; messages: CopilotMessage[]; venueId: string }
  | { type: "loadFailed"; error: unknown }
  /** Il primo messaggio ha creato la conversazione su questa sede. */
  | { type: "created"; venueId: string }
  | { type: "send"; text: string; userId: string; assistantId: string }
  | { type: "event"; event: SseEvent }
  /** Lo stream è finito: se manca il `done`, la risposta si è interrotta. */
  | { type: "ended" }
  | { type: "stopped" }
  | { type: "failed"; message: string };

export const initialChatState: ChatState = {
  messages: [],
  activity: null,
  busy: false,
  venueId: null,
  loading: false,
  loadError: null,
};

export const STOPPED_LABEL = "Risposta interrotta.";
export const CUT_LABEL = "La risposta si è interrotta. Riprova.";

/** Le risposte salvate a metà si mostrano con il loro motivo. */
function fromStored(m: CopilotMessage): ChatMessage {
  const base: ChatMessage = { id: m.id, role: m.role, content: m.content, status: m.status, ...(m.proposal ? { proposal: m.proposal } : {}) };
  if (m.status === "aborted") return { ...base, error: STOPPED_LABEL };
  if (m.status === "error") return { ...base, error: m.content ? CUT_LABEL : "Il Copilot non ha potuto rispondere." };
  return base;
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

    case "opening":
      return { ...initialChatState, loading: true };

    case "loaded":
      return { ...initialChatState, venueId: action.venueId, messages: action.messages.map(fromStored) };

    case "loadFailed":
      return { ...initialChatState, loadError: action.error };

    case "created":
      return { ...state, venueId: action.venueId };

    case "send":
      return {
        ...state,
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
        case "proposal":
          return {
            ...state,
            messages: updateStreaming(state, (m) => ({ ...m, proposal: { id: event.proposalId, summary: event.summary } })),
          };
        case "error":
          return { ...state, activity: null, messages: updateStreaming(state, (m) => ({ ...m, status: "error", error: event.message })) };
        case "done":
          return { ...state, busy: false, activity: null, messages: updateStreaming(state, (m) => ({ ...m, status: "complete" })) };
        default:
          // meta, tool_end, sources: per ora niente da mostrare.
          return state;
      }
    }

    case "ended":
      return { ...state, busy: false, activity: null, messages: updateStreaming(state, (m) => ({ ...m, status: "error", error: CUT_LABEL })) };

    case "stopped":
      return { ...state, busy: false, activity: null, messages: updateStreaming(state, (m) => ({ ...m, status: "aborted", error: STOPPED_LABEL })) };

    case "failed":
      return { ...state, busy: false, activity: null, messages: updateStreaming(state, (m) => ({ ...m, status: "error", error: action.message })) };
  }
}
