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
});
