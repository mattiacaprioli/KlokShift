import type { SupabaseClient } from "@supabase/supabase-js";

// Lo storico delle chat del Copilot (migration copilot_conversations).
// Lettura dalle tabelle con la RLS, scrittura solo con le RPC (ADR-0011).
// Sempre con il client dell'utente: chi non gestisce più la sede non vede più nulla.

export type MessageRole = "user" | "assistant";
export type MessageStatus = "complete" | "error" | "aborted";

export interface Conversation {
  id: string;
  venueId: string;
  title: string | null;
  createdAt: string;
  lastMessageAt: string;
}

/** La bozza creata da una risposta: torna nello storico con il riquadro «Apri e decidi». */
export interface MessageProposal {
  id: string;
  summary: string;
}

/** Uno strumento usato da una risposta, per il registro (US-12): mai argomenti né risultati. */
export interface MessageToolCall {
  /** Senza il prefisso del server: «list_shifts». */
  tool: string;
  ok: boolean;
  /** Quanto ci ha messo, in millisecondi. */
  ms: number;
}

export interface StoredMessage {
  id: string;
  role: MessageRole;
  content: string;
  status: MessageStatus;
  createdAt: string;
  proposal: MessageProposal | null;
}

export type ConversationErrorCode = "not_allowed" | "workspace_read_only" | "not_found";

/** Il database ha detto no: sede non gestita, chat non tua, azienda in sola lettura. */
export class ConversationError extends Error {
  constructor(readonly code: ConversationErrorCode) {
    super(code);
    this.name = "ConversationError";
  }
}

export interface ConversationStore {
  create(venueId: string): Promise<string>;
  /** Le mie conversazioni, dall'ultima usata. La RLS mostra solo quelle delle sedi che gestisco ancora. */
  list(limit: number): Promise<Conversation[]>;
  /** null se non esiste o non è (più) tua: per chi chiede è lo stesso. */
  get(id: string): Promise<Conversation | null>;
  /** Gli ultimi `limit` messaggi, dal più vecchio al più nuovo. */
  messages(id: string, limit: number): Promise<StoredMessage[]>;
  addMessage(
    id: string,
    role: MessageRole,
    content: string,
    status?: MessageStatus,
    proposal?: MessageProposal,
    tools?: MessageToolCall[],
  ): Promise<string>;
  /** Elimina una MIA conversazione, con i messaggi. not_found se non c'è o non è mia. */
  remove(id: string): Promise<void>;
}

function fail(error: { message: string }): never {
  if (error.message === "not_allowed" || error.message === "workspace_read_only" || error.message === "not_found") {
    throw new ConversationError(error.message);
  }
  throw new Error(`Supabase: ${error.message}`);
}

interface ConversationRow {
  id: string;
  venue_id: string;
  title: string | null;
  created_at: string;
  last_message_at: string;
}

const toConversation = (row: ConversationRow): Conversation => ({
  id: row.id,
  venueId: row.venue_id,
  title: row.title,
  createdAt: row.created_at,
  lastMessageAt: row.last_message_at,
});

interface MessageRow {
  id: string;
  role: MessageRole;
  content: string;
  status: MessageStatus;
  created_at: string;
  proposal: MessageProposal | null;
}

export function createConversationStore(supabase: SupabaseClient): ConversationStore {
  return {
    async create(venueId) {
      const { data, error } = await supabase.rpc("create_copilot_conversation", { p_venue: venueId });
      if (error) fail(error);
      return data as string;
    },

    async list(limit) {
      const { data, error } = await supabase
        .from("ai_conversations")
        .select("id, venue_id, title, created_at, last_message_at")
        .order("last_message_at", { ascending: false })
        .limit(limit)
        .returns<ConversationRow[]>();
      if (error) fail(error);
      return (data ?? []).map(toConversation);
    },

    async get(id) {
      const { data, error } = await supabase
        .from("ai_conversations")
        .select("id, venue_id, title, created_at, last_message_at")
        .eq("id", id)
        .maybeSingle<ConversationRow>();
      if (error) fail(error);
      return data ? toConversation(data) : null;
    },

    async messages(id, limit) {
      // I più recenti dal database, poi in ordine di lettura.
      const { data, error } = await supabase
        .from("ai_messages")
        .select("id, role, content, status, created_at, proposal")
        .eq("conversation_id", id)
        .order("created_at", { ascending: false })
        .limit(limit)
        .returns<MessageRow[]>();
      if (error) fail(error);
      return (data ?? [])
        .reverse()
        .map((m) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          status: m.status,
          createdAt: m.created_at,
          proposal: m.proposal ?? null,
        }));
    },

    async addMessage(id, role, content, status = "complete", proposal, tools) {
      const { data, error } = await supabase.rpc("add_copilot_message", {
        p_conversation: id,
        p_role: role,
        p_content: content,
        p_status: status,
        ...(proposal ? { p_proposal: proposal } : {}),
        // Solo se ce ne sono: le risposte senza strumenti chiamano la RPC come prima.
        ...(tools && tools.length > 0 ? { p_tools: tools.slice(0, 16) } : {}),
      });
      if (error) fail(error);
      return data as string;
    },

    async remove(id) {
      const { error } = await supabase.rpc("delete_copilot_conversation", { p_conversation: id });
      if (error) fail(error);
    },
  };
}
