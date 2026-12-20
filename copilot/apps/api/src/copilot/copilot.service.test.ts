import type { SseEvent } from "@copilot/contracts";
import { describe, expect, it } from "vitest";
import type { CopilotInput } from "../agent/stream.js";
import { fakeConversationStore } from "../testing/fake-conversation-store.js";
import { CopilotService, type CopilotRunner } from "./copilot.service.js";

const CONV = { id: "conv-1", venueId: "v-centro", title: null, createdAt: "t", lastMessageAt: "t" };

function setup(events: SseEvent[], opts: { throwAfter?: number } = {}) {
  const { store, messages } = fakeConversationStore([CONV]);
  const inputs: CopilotInput[] = [];
  const runner: CopilotRunner = async function* (input) {
    inputs.push(input);
    let i = 0;
    for (const e of events) {
      if (opts.throwAfter !== undefined && i++ === opts.throwAfter) throw new Error("boom");
      yield e;
    }
  };
  const service = new CopilotService(() => store, runner);
  return { service, store, messages, inputs };
}

async function drain(events: AsyncIterable<SseEvent>, stopAfter = Infinity) {
  const out: SseEvent[] = [];
  for await (const e of events) {
    out.push(e);
    if (out.length >= stopAfter) break; // come il controller quando il manager chiude la chat
  }
  return out;
}

const request = (text: string) => ({ token: "t", conversationId: "conv-1", text, signal: new AbortController().signal });
const answer = (text: string): SseEvent[] => [
  { type: "meta", conversationId: "conv-1", messageId: "x" },
  { type: "token", text: text.slice(0, 5) },
  { type: "token", text: text.slice(5) },
  { type: "done" },
];

describe("CopilotService.reply", () => {
  it("salva la domanda prima e la risposta intera dopo", async () => {
    const { service, messages } = setup(answer("Lavorano Emma e Luca."));
    await drain((await service.reply(request("Chi lavora sabato?")))!);
    expect(messages.map((m) => [m.role, m.content, m.status])).toEqual([
      ["user", "Chi lavora sabato?", "complete"],
      ["assistant", "Lavorano Emma e Luca.", "complete"],
    ]);
  });

  it("la bozza creata resta attaccata alla risposta", async () => {
    const { service, messages } = setup([
      { type: "proposal", proposalId: "p-1", summary: "3 posti coperti" },
      ...answer("Ho preparato la bozza."),
    ]);
    await drain((await service.reply(request("Prepara la settimana")))!);
    expect(messages.at(-1)).toMatchObject({ role: "assistant", proposal: { id: "p-1", summary: "3 posti coperti" } });
  });

  it("la risposta ricorda gli strumenti usati, con l'esito (registro US-12)", async () => {
    const { service, messages } = setup([
      { type: "tool_start", tool: "klokshift_list_shifts", label: "Controllo i turni" },
      { type: "tool_end", tool: "klokshift_list_shifts", ok: true },
      { type: "tool_start", tool: "klokshift_get_worked_hours", label: "Calcolo le ore" },
      { type: "tool_end", tool: "klokshift_get_worked_hours", ok: false },
      ...answer("Lavorano Emma e Luca."),
    ]);
    await drain((await service.reply(request("Chi lavora sabato?")))!);
    expect(messages.at(-1)).toMatchObject({
      tools: [
        { tool: "list_shifts", ok: true, ms: expect.any(Number) },
        { tool: "get_worked_hours", ok: false, ms: expect.any(Number) },
      ],
    });
  });

  it("al secondo messaggio il modello vede lo storico, e la sede della chat", async () => {
    const { service, inputs } = setup(answer("Lavorano Emma e Luca."));
    await drain((await service.reply(request("Chi lavora sabato?")))!);
    await drain((await service.reply(request("E domenica?")))!);
    expect(inputs[1]).toMatchObject({
      venueId: "v-centro",
      text: "E domenica?",
      history: [
        { role: "user", content: "Chi lavora sabato?" },
        { role: "assistant", content: "Lavorano Emma e Luca." },
      ],
    });
  });

  it("una risposta interrotta si salva come aborted e il modello non la rivede", async () => {
    const { service, messages, inputs } = setup(answer("Lavorano Emma e Luca."));
    await drain((await service.reply(request("Chi lavora sabato?")))!, 2);
    expect(messages.at(-1)).toMatchObject({ role: "assistant", content: "Lavor", status: "aborted" });

    await drain((await service.reply(request("Riprova")))!);
    expect(inputs[1]?.history).toEqual([{ role: "user", content: "Chi lavora sabato?" }]);
  });

  it("un evento di errore si salva come error", async () => {
    const { service, messages } = setup([
      { type: "meta", conversationId: "conv-1", messageId: "x" },
      { type: "error", code: "mcp_unavailable", message: "..." },
      { type: "done" },
    ]);
    await drain((await service.reply(request("Chi lavora?")))!);
    expect(messages.at(-1)).toMatchObject({ role: "assistant", content: "", status: "error" });
  });

  it("se il Copilot si rompe a metà, salva comunque con error", async () => {
    const { service, messages } = setup(answer("Lavorano Emma e Luca."), { throwAfter: 2 });
    await expect(drain((await service.reply(request("Chi lavora?")))!)).rejects.toThrow("boom");
    expect(messages.at(-1)).toMatchObject({ content: "Lavor", status: "error" });
  });

  it("conversazione non trovata: null, e niente salvato", async () => {
    const { service, messages } = setup(answer("x"));
    expect(await service.reply({ ...request("ciao"), conversationId: "altra" })).toBeNull();
    expect(messages).toEqual([]);
  });
});
