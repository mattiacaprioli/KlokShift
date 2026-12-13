import type { ApproveResult, ProposalConflict, ProposalStatus, ProposalSummary, ProposalView, SseEvent } from "./contracts";
import { readSseEvents } from "./sse";

// Il client HTTP del servizio Copilot (copilot/apps/api). Ogni chiamata porta il
// token Supabase dell'utente: il servizio non ha permessi suoi, usa i suoi.

export type CopilotErrorCode =
  | "unauthorized"
  | "not_allowed"
  | "workspace_read_only"
  | "not_found"
  | "invalid_request"
  | "proposal_conflicts"
  | "proposal_not_pending"
  | "proposal_expired"
  | "proposal_invalid"
  | "week_started"
  | "unknown_week_template"
  | "unavailable";

export class CopilotApiError extends Error {
  constructor(
    readonly code: CopilotErrorCode,
    /** Solo con `proposal_conflicts`: le assegnazioni che non passano più le regole. */
    readonly conflicts: ProposalConflict[] = [],
  ) {
    super(code);
    this.name = "CopilotApiError";
  }
}

export type MessageRole = "user" | "assistant";
export type MessageStatus = "complete" | "error" | "aborted";

export type CopilotMessage = {
  id: string;
  role: MessageRole;
  content: string;
  status: MessageStatus;
  createdAt: string;
  /** La bozza che questa risposta ha creato: riaprendo la chat torna il riquadro «Apri e decidi». */
  proposal?: { id: string; summary: string } | null;
};

export type CopilotTranscript = {
  id: string;
  venueId: string;
  title: string | null;
  messages: CopilotMessage[];
};

/** Una conversazione nello storico: il titolo è la prima domanda (null finché non c'è). */
export type CopilotConversation = {
  id: string;
  venueId: string;
  title: string | null;
  createdAt: string;
  lastMessageAt: string;
};

export type ProposalFilters = {
  venueId?: string;
  /** «decided» = lo storico: tutto tranne «da decidere». */
  status?: ProposalStatus | "decided";
  /** Il lunedì, "AAAA-MM-GG". */
  weekStart?: string;
  cursor?: string;
  limit?: number;
};

export type ProposalPage = { proposals: ProposalSummary[]; nextCursor: string | null };

/** Da dove partono i turni della settimana preparata con il pulsante. */
export type PrepareFrom =
  | { from: "previous_week" }
  | { from: "week_template"; weekTemplateId: string }
  | { from: "drafts" };

/** Perché non è nata una bozza: non c'era niente da fare. */
export type PrepareNothing = "empty_source" | "nothing_to_create" | "no_draft_shifts" | "all_covered";

export type PrepareResult = { proposalId: string; reason: null } | { proposalId: null; reason: PrepareNothing };

export type CopilotApi = {
  listConversations(): Promise<CopilotConversation[]>;
  createConversation(venueId: string): Promise<string>;
  getConversation(id: string): Promise<CopilotTranscript>;
  /** Elimina una mia conversazione, con domande e risposte. */
  deleteConversation(id: string): Promise<void>;
  sendMessage(id: string, text: string, signal: AbortSignal): AsyncGenerator<SseEvent>;
  /** Le bozze dalla più nuova, a pagine; senza sede, tutte quelle che puoi vedere. */
  listProposals(filters?: ProposalFilters): Promise<ProposalPage>;
  getProposal(id: string): Promise<ProposalView>;
  /** Senza `indexes` approva tutto. Tutto o niente: con un conflitto non scrive nulla. */
  approveProposal(id: string, indexes?: number[]): Promise<ApproveResult>;
  rejectProposal(id: string, note?: string): Promise<void>;
  /** Il pulsante in Turni: la bozza senza chat (il pianificatore, niente LLM). */
  prepareWeek(input: { venueId: string; weekStart: string } & PrepareFrom): Promise<PrepareResult>;
};

type Options = {
  baseUrl: string;
  /** Il token di accesso attuale; null se la sessione non c'è più. */
  getToken(): Promise<string | null>;
  fetch?: typeof fetch;
};

const KNOWN: CopilotErrorCode[] = [
  "not_allowed",
  "workspace_read_only",
  "not_found",
  "invalid_request",
  "proposal_conflicts",
  "proposal_not_pending",
  "proposal_expired",
  "proposal_invalid",
  "week_started",
  "unknown_week_template",
];

async function errorFrom(res: Response): Promise<CopilotApiError> {
  if (res.status === 401) return new CopilotApiError("unauthorized");
  const body = (await res.json().catch(() => null)) as { error?: string; conflicts?: ProposalConflict[] } | null;
  const code = KNOWN.find((c) => c === body?.error);
  return new CopilotApiError(code ?? "unavailable", code === "proposal_conflicts" ? (body?.conflicts ?? []) : []);
}

export function createCopilotApi({ baseUrl, getToken, fetch: doFetch = globalThis.fetch }: Options): CopilotApi {
  const base = baseUrl.replace(/\/+$/, "");

  async function request(path: string, init: RequestInit = {}): Promise<Response> {
    const token = await getToken();
    if (!token) throw new CopilotApiError("unauthorized");
    let res: Response;
    try {
      res = await doFetch(`${base}${path}`, {
        ...init,
        headers: { ...init.headers, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      });
    } catch (err) {
      if (init.signal?.aborted) throw err; // lo stop dell'utente non è un guasto
      throw new CopilotApiError("unavailable");
    }
    if (!res.ok) throw await errorFrom(res);
    return res;
  }

  return {
    async createConversation(venueId) {
      const res = await request("/copilot/conversations", { method: "POST", body: JSON.stringify({ venueId }) });
      return ((await res.json()) as { id: string }).id;
    },

    async listConversations() {
      const res = await request("/copilot/conversations");
      return ((await res.json()) as { conversations: CopilotConversation[] }).conversations;
    },

    async deleteConversation(id) {
      await request(`/copilot/conversations/${encodeURIComponent(id)}`, { method: "DELETE" });
    },

    async getConversation(id) {
      const res = await request(`/copilot/conversations/${encodeURIComponent(id)}`);
      return (await res.json()) as CopilotTranscript;
    },

    async *sendMessage(id, text, signal) {
      const res = await request(`/copilot/conversations/${encodeURIComponent(id)}/messages`, {
        method: "POST",
        body: JSON.stringify({ text }),
        signal,
      });
      if (!res.body) throw new CopilotApiError("unavailable");
      yield* readSseEvents(res.body);
    },

    async listProposals(filters = {}) {
      const query = new URLSearchParams();
      for (const [key, value] of Object.entries(filters)) if (value !== undefined && value !== "") query.set(key, String(value));
      const res = await request(`/copilot/proposals?${query}`);
      return (await res.json()) as ProposalPage;
    },

    async getProposal(id) {
      const res = await request(`/copilot/proposals/${encodeURIComponent(id)}`);
      return (await res.json()) as ProposalView;
    },

    async approveProposal(id, indexes) {
      const res = await request(`/copilot/proposals/${encodeURIComponent(id)}/approve`, {
        method: "POST",
        body: JSON.stringify(indexes ? { indexes } : {}),
      });
      return (await res.json()) as ApproveResult;
    },

    async prepareWeek(input) {
      const res = await request("/copilot/proposals/prepare", { method: "POST", body: JSON.stringify(input) });
      return (await res.json()) as PrepareResult;
    },

    async rejectProposal(id, note) {
      await request(`/copilot/proposals/${encodeURIComponent(id)}/reject`, {
        method: "POST",
        body: JSON.stringify(note ? { note } : {}),
      });
    },
  };
}
