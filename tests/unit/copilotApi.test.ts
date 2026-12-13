import { describe, expect, it } from "vitest";
import { CopilotApiError, createCopilotApi } from "../../web/src/copilot/api";

type Call = { url: string; init: RequestInit };

function apiAnswering(res: () => Response, token: string | null = "tok") {
  const calls: Call[] = [];
  const api = createCopilotApi({
    baseUrl: "http://localhost:3100/",
    getToken: async () => token,
    fetch: (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return res();
    }) as typeof fetch,
  });
  return { api, calls };
}

const json = (status: number, body: unknown) => () =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("createCopilotApi", () => {
  it("manda il token dell'utente e crea la conversazione", async () => {
    const { api, calls } = apiAnswering(json(201, { id: "conv-1" }));
    expect(await api.createConversation("v-1")).toBe("conv-1");
    expect(calls[0]?.url).toBe("http://localhost:3100/copilot/conversations");
    expect(calls[0]?.init.headers).toMatchObject({ Authorization: "Bearer tok" });
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ venueId: "v-1" });
  });

  it("elimina una conversazione con DELETE", async () => {
    const { api, calls } = apiAnswering(() => new Response(null, { status: 204 }));
    await api.deleteConversation("conv-1");
    expect(calls[0]?.url).toBe("http://localhost:3100/copilot/conversations/conv-1");
    expect(calls[0]?.init.method).toBe("DELETE");
    await expect(apiAnswering(json(404, { error: "not_found" })).api.deleteConversation("x")).rejects.toEqual(
      new CopilotApiError("not_found"),
    );
  });

  it("senza sessione non chiama nemmeno il server", async () => {
    const { api, calls } = apiAnswering(json(201, {}), null);
    await expect(api.createConversation("v-1")).rejects.toEqual(new CopilotApiError("unauthorized"));
    expect(calls).toEqual([]);
  });

  it("traduce i rifiuti del server in codici", async () => {
    await expect(apiAnswering(json(403, { error: "not_allowed" })).api.createConversation("v")).rejects.toEqual(
      new CopilotApiError("not_allowed"),
    );
    await expect(apiAnswering(json(404, { error: "not_found" })).api.getConversation("c")).rejects.toEqual(
      new CopilotApiError("not_found"),
    );
    await expect(apiAnswering(json(500, {})).api.getConversation("c")).rejects.toEqual(new CopilotApiError("unavailable"));
  });

  it("legge gli eventi della risposta", async () => {
    const sse = 'data: {"type":"token","text":"Ciao"}\n\ndata: {"type":"done"}\n\n';
    const { api } = apiAnswering(() => new Response(sse, { status: 200, headers: { "Content-Type": "text/event-stream" } }));
    const events = [];
    for await (const e of api.sendMessage("conv-1", "ciao", new AbortController().signal)) events.push(e);
    expect(events).toEqual([{ type: "token", text: "Ciao" }, { type: "done" }]);
  });

  it("le bozze: elenco filtrato, approvazione parziale, rifiuto con nota", async () => {
    const { api, calls } = apiAnswering(json(200, { proposals: [], nextCursor: null, status: "partially_approved", applied: [] }));
    await api.listProposals({ venueId: "v-1", status: "pending", weekStart: undefined, cursor: "c1" });
    await api.approveProposal("p-1", [0, 2]);
    await api.approveProposal("p-1");
    await api.rejectProposal("p-1", "Troppi avvisi");
    expect(calls.map((c) => [c.init.method ?? "GET", c.url, c.init.body ? JSON.parse(String(c.init.body)) : null])).toEqual([
      ["GET", "http://localhost:3100/copilot/proposals?venueId=v-1&status=pending&cursor=c1", null],
      ["POST", "http://localhost:3100/copilot/proposals/p-1/approve", { indexes: [0, 2] }],
      ["POST", "http://localhost:3100/copilot/proposals/p-1/approve", {}],
      ["POST", "http://localhost:3100/copilot/proposals/p-1/reject", { note: "Troppi avvisi" }],
    ]);
  });

  it("un 409 con i conflitti li porta nell'errore", async () => {
    const conflicts = [{ rule: "R3", message: "Emma è assente.", shiftId: "s-1", venueMemberId: "vm-1" }];
    const error = await apiAnswering(json(409, { error: "proposal_conflicts", conflicts }))
      .api.approveProposal("p-1")
      .catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "proposal_conflicts", conflicts });
    await expect(apiAnswering(json(409, { error: "proposal_expired" })).api.approveProposal("p-1")).rejects.toEqual(
      new CopilotApiError("proposal_expired"),
    );
  });
});
