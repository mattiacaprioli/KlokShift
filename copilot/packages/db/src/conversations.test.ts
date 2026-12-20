import { describe, expect, it } from "vitest";
import { createUserClient } from "./client.js";
import { ConversationError, createConversationStore } from "./conversations.js";

interface Call {
  url: string;
  method: string;
  body: unknown;
}

/** Un Supabase finto: registra le richieste e risponde sempre `status` + `body`. */
function storeAnswering(status: number, body: unknown) {
  const calls: Call[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : null });
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  };
  const client = createUserClient({ url: "https://test.supabase.co", publishableKey: "pk", fetch: fetch as typeof globalThis.fetch }, "t");
  return { store: createConversationStore(client), calls };
}

describe("createConversationStore", () => {
  it("apre la conversazione con la RPC, non con un insert", async () => {
    const { store, calls } = storeAnswering(200, "conv-1");
    expect(await store.create("v-centro")).toBe("conv-1");
    expect(calls[0]).toMatchObject({
      url: "https://test.supabase.co/rest/v1/rpc/create_copilot_conversation",
      method: "POST",
      body: { p_venue: "v-centro" },
    });
  });

  it("se il database dice not_allowed, l'errore ha un codice leggibile", async () => {
    const { store } = storeAnswering(403, { code: "42501", message: "not_allowed", details: null, hint: null });
    await expect(store.create("v-altrui")).rejects.toEqual(new ConversationError("not_allowed"));
  });

  it("elimina con la RPC; se non è mia, not_found", async () => {
    const ok = storeAnswering(200, null);
    await ok.store.remove("conv-1");
    expect(ok.calls[0]).toMatchObject({
      url: "https://test.supabase.co/rest/v1/rpc/delete_copilot_conversation",
      method: "POST",
      body: { p_conversation: "conv-1" },
    });
    const { store } = storeAnswering(404, { code: "P0002", message: "not_found", details: null, hint: null });
    await expect(store.remove("conv-x")).rejects.toEqual(new ConversationError("not_found"));
  });

  it("una conversazione non visibile è null", async () => {
    const { store } = storeAnswering(200, []);
    expect(await store.get("conv-x")).toBeNull();
  });

  it("i messaggi arrivano dal più vecchio al più nuovo", async () => {
    const { store, calls } = storeAnswering(200, [
      { id: "m2", role: "assistant", content: "Lavorano Emma e Luca.", status: "complete", created_at: "2026-12-05T10:00:05Z" },
      { id: "m1", role: "user", content: "Chi lavora sabato?", status: "complete", created_at: "2026-12-05T10:00:00Z" },
    ]);
    const messages = await store.messages("conv-1", 20);
    expect(messages.map((m) => m.id)).toEqual(["m1", "m2"]);
    expect(calls[0]?.url).toContain("order=created_at.desc");
    expect(calls[0]?.url).toContain("limit=20");
  });

  it("il messaggio passa dalla RPC con il suo stato", async () => {
    const { store, calls } = storeAnswering(200, "m-1");
    await store.addMessage("conv-1", "assistant", "", "aborted");
    expect(calls[0]).toMatchObject({
      url: "https://test.supabase.co/rest/v1/rpc/add_copilot_message",
      body: { p_conversation: "conv-1", p_role: "assistant", p_content: "", p_status: "aborted" },
    });
  });

  it("la risposta che crea una bozza la salva con sé", async () => {
    const { store, calls } = storeAnswering(200, "m-2");
    await store.addMessage("conv-1", "assistant", "Ho preparato la bozza.", "complete", { id: "p-1", summary: "3 posti coperti" });
    expect(calls[0]?.body).toMatchObject({ p_proposal: { id: "p-1", summary: "3 posti coperti" } });
  });

  it("la risposta salva gli strumenti usati; senza strumenti la chiamata resta quella di prima", async () => {
    const { store, calls } = storeAnswering(200, "m-3");
    await store.addMessage("conv-1", "assistant", "Sabato lavora Giulia.", "complete", undefined, [{ tool: "list_shifts", ok: true, ms: 120 }]);
    expect(calls[0]?.body).toMatchObject({ p_tools: [{ tool: "list_shifts", ok: true, ms: 120 }] });
    await store.addMessage("conv-1", "assistant", "Ciao.", "complete", undefined, []);
    expect(calls[1]?.body).not.toHaveProperty("p_tools");
  });

  it("l'elenco parte dall'ultima conversazione usata", async () => {
    const { store, calls } = storeAnswering(200, [
      { id: "c2", venue_id: "v", title: "Chi lavora sabato?", created_at: "t1", last_message_at: "t3" },
    ]);
    expect(await store.list(30)).toEqual([
      { id: "c2", venueId: "v", title: "Chi lavora sabato?", createdAt: "t1", lastMessageAt: "t3" },
    ]);
    expect(calls[0]?.url).toContain("order=last_message_at.desc");
    expect(calls[0]?.url).toContain("limit=30");
  });
});
