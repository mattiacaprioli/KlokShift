import type { SseEvent } from "./contracts";
import { readSseEvents } from "./sse";

// Il client HTTP del servizio Copilot (copilot/apps/api). Ogni chiamata porta il
// token Supabase dell'utente: il servizio non ha permessi suoi, usa i suoi.

export type CopilotErrorCode =
  | "unauthorized"
  | "not_allowed"
  | "workspace_read_only"
  | "not_found"
  | "invalid_request"
  | "unavailable";

export class CopilotApiError extends Error {
  constructor(readonly code: CopilotErrorCode) {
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
};

export type CopilotTranscript = {
  id: string;
  venueId: string;
  title: string | null;
  messages: CopilotMessage[];
};

export type CopilotApi = {
  createConversation(venueId: string): Promise<string>;
  getConversation(id: string): Promise<CopilotTranscript>;
  sendMessage(id: string, text: string, signal: AbortSignal): AsyncGenerator<SseEvent>;
};

type Options = {
  baseUrl: string;
  /** Il token di accesso attuale; null se la sessione non c'è più. */
  getToken(): Promise<string | null>;
  fetch?: typeof fetch;
};

const KNOWN: CopilotErrorCode[] = ["not_allowed", "workspace_read_only", "not_found", "invalid_request"];

async function errorFrom(res: Response): Promise<CopilotApiError> {
  if (res.status === 401) return new CopilotApiError("unauthorized");
  const body = (await res.json().catch(() => null)) as { error?: string } | null;
  const code = KNOWN.find((c) => c === body?.error);
  return new CopilotApiError(code ?? "unavailable");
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
  };
}
