import { tool } from "@langchain/core/tools";
import { AIMessage, createAgent, createMiddleware, FakeToolCallingModel, HumanMessage, ToolMessage } from "langchain";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { asksSingleShiftChange, createCopilotAgent, isTimeout, MAX_TOOL_CALLS, shiftWasSaid, toolResultToText } from "./agent.js";
import { dayPartMentioned, inPart } from "./daypart.js";

// Un tool finto con lo stesso nome che avrà quello vero (prefisso "klokshift_" dall'adapter MCP).
const calls: string[] = [];
const listVenues = tool(
  async () => {
    calls.push("klokshift_list_venues");
    return JSON.stringify({ venues: [{ id: "v1", name: "Centro" }] });
  },
  { name: "klokshift_list_venues", description: "Le sedi gestite", schema: z.object({}) },
);

const callListVenues = (id: string) => [{ name: "klokshift_list_venues", args: {}, id }];

describe("createCopilotAgent", () => {
  it("chiama il tool e poi risponde", async () => {
    calls.length = 0;
    const model = new FakeToolCallingModel({ toolCalls: [callListVenues("c1"), []] });
    const agent = createCopilotAgent({ model, tools: [listVenues], systemPrompt: "Sei il Copilot." });

    const result = await agent.invoke({ messages: [{ role: "user", content: "Quali sedi gestisco?" }] });

    expect(calls).toEqual(["klokshift_list_venues"]);
    const last = result.messages.at(-1);
    expect(AIMessage.isInstance(last) && (last.tool_calls?.length ?? 0) === 0).toBe(true);
  });

  it("registra ogni tool chiamato, con argomenti ed esito", async () => {
    const logs: unknown[] = [];
    const model = new FakeToolCallingModel({ toolCalls: [callListVenues("c1"), []] });
    const agent = createCopilotAgent({ model, tools: [listVenues], systemPrompt: "s", logToolCall: (e) => logs.push(e) });

    await agent.invoke({ messages: [{ role: "user", content: "Quali sedi gestisco?" }] });

    expect(logs).toEqual([
      { event: "copilot.tool_call", tool: "klokshift_list_venues", args: {}, durationMs: expect.any(Number), ok: true },
    ]);
  });

  it(`si ferma dopo ${MAX_TOOL_CALLS} chiamate ai tool, anche se il modello ne vorrebbe altre`, async () => {
    calls.length = 0;
    const model = new FakeToolCallingModel({ toolCalls: Array.from({ length: 20 }, (_, i) => callListVenues(`c${i}`)) });
    const agent = createCopilotAgent({ model, tools: [listVenues], systemPrompt: "Sei il Copilot." });

    await agent.invoke({ messages: [{ role: "user", content: "Gira all'infinito" }] });

    expect(calls.length).toBeLessThanOrEqual(MAX_TOOL_CALLS);
  });
});

describe("bozza dai modelli: i giorni li decide il manager", () => {
  const proposed: unknown[] = [];
  const propose = tool(
    async (args) => {
      proposed.push(args);
      return JSON.stringify({ proposalId: "p-1" });
    },
    {
      name: "klokshift_propose_schedule",
      description: "Bozza",
      schema: z.object({ weekStart: z.string(), templates: z.array(z.object({ templateId: z.string(), days: z.array(z.string()) })).optional() }),
    },
  );
  const callPropose = (id: string, days: string[]) => [
    { name: "klokshift_propose_schedule", args: { weekStart: "2026-12-14", templates: [{ templateId: "t-1", days }] }, id },
  ];
  const toolMessages = (messages: unknown[]) => messages.filter((m) => ToolMessage.isInstance(m)) as ToolMessage[];

  it("giorni inventati: lo strumento non parte e il modello deve chiedere", async () => {
    proposed.length = 0;
    const model = new FakeToolCallingModel({ toolCalls: [callPropose("c1", ["lunedì", "martedì"]), []] });
    const agent = createCopilotAgent({ model, tools: [propose], systemPrompt: "s", userTexts: ["Prepara la settimana dai modelli"] });

    const result = await agent.invoke({ messages: [{ role: "user", content: "Prepara la settimana dai modelli" }] });

    expect(proposed).toEqual([]);
    const [refusal] = toolMessages(result.messages);
    expect(refusal?.status).toBe("error");
    expect(String(refusal?.content)).toContain("chiedi al manager");
  });

  it("giorni scritti dal manager, anche nel messaggio prima: si procede", async () => {
    proposed.length = 0;
    const model = new FakeToolCallingModel({ toolCalls: [callPropose("c1", ["lunedì", "martedì", "sabato"]), []] });
    const agent = createCopilotAgent({
      model,
      tools: [propose],
      systemPrompt: "s",
      userTexts: ["Prepara la settimana dai modelli", "Mattina da lunedì a martedì, Responsabile sabato"],
    });

    await agent.invoke({ messages: [{ role: "user", content: "Mattina da lunedì a martedì, Responsabile sabato" }] });

    expect(proposed).toHaveLength(1);
  });

  it("una sola bozza per messaggio", async () => {
    proposed.length = 0;
    const model = new FakeToolCallingModel({ toolCalls: [callPropose("c1", ["lunedì"]), callPropose("c2", ["lunedì"]), []] });
    const agent = createCopilotAgent({ model, tools: [propose], systemPrompt: "s", userTexts: ["Mattina lunedì"] });

    const result = await agent.invoke({ messages: [{ role: "user", content: "Mattina lunedì" }] });

    expect(proposed).toHaveLength(1);
    expect(toolMessages(result.messages).at(-1)?.status).toBe("error");
  });
});

describe("toolResultToText", () => {
  it("un risultato a blocchi arriva al modello come testo", async () => {
    let seen: unknown;
    const spy = createMiddleware({
      name: "Spy",
      wrapModelCall: async (req, handler) => {
        const last = req.messages.at(-1);
        if (ToolMessage.isInstance(last)) seen = last.content;
        return handler(req);
      },
    });
    // Simula un tool MCP che risponde a blocchi.
    const blocks = createMiddleware({
      name: "Blocks",
      wrapToolCall: async (req) =>
        new ToolMessage({
          content: [{ type: "text", text: "prima parte" }, { type: "text", text: "seconda parte" }],
          tool_call_id: req.toolCall.id!,
          name: req.toolCall.name,
        }),
    });
    const agent = createAgent({
      model: new FakeToolCallingModel({ toolCalls: [callListVenues("c1"), []] }),
      tools: [listVenues],
      middleware: [spy, toolResultToText, blocks],
    });

    await agent.invoke({ messages: [{ role: "user", content: "x" }] });

    expect(seen).toBe("prima parte\n\nseconda parte");
  });
});

describe("shiftWasSaid", () => {
  it.each([
    ["Pranzo", "metti Carlo al pranzo di lunedì", true],
    ["11:00", "nella bozza dell'11 gennaio metti Carlo lunedì", false],
    ["11:00", "metti Carlo lunedì alle 11", true],
    ["09:00", "il turno delle 9 di lunedì", true],
    ["18:30", "turno 18.30", true],
    ["Cena", "metti Carlo lunedì", false],
  ])("%s in «%s» → %s", (shift, text, expected) => expect(shiftWasSaid(shift, text)).toBe(expected));
});

describe("richieste che si fanno in Turni", () => {
  it.each([
    ["Aggiungi un turno di pranzo lunedì 21 dalle 12 alle 15", true],
    ["Sposta la cena di venerdì alle 19", true],
    ["Pubblica i turni della prossima settimana", true],
    ["Prepara i turni della prossima settimana", false],
    ["Aggiungi alla bozza Paolo lunedì", false],
    ["Crea i turni dai modelli", false],
  ])("%s → %s", (text, expected) => expect(asksSingleShiftChange(text)).toBe(expected));
});

describe("parte del giorno", () => {
  it("stasera = dalle 17, stamattina = prima delle 12", () => {
    expect(dayPartMentioned("Chi lavora stasera?")).toBe("sera");
    expect(dayPartMentioned("chi c'è stamattina")).toBe("mattina");
    expect(dayPartMentioned("chi lavora oggi")).toBeNull();
    expect(inPart("18:00:00", "sera")).toBe(true);
    expect(inPart("11:00:00", "sera")).toBe(false);
    expect(inPart("09:00:00", "mattina")).toBe(true);
  });
});

describe("nuovo tentativo sui timeout (specifica §15)", () => {
  // Come lo lancia @langchain/mcp-adapters: «Error calling tool …», con l'errore dell'SDK come causa.
  const timedOut = () => new Error("Error calling tool list_shifts: SdkError: Request timed out", { cause: new Error("Request timed out") });

  it("riconosce un timeout, anche dentro la causa, e non gli altri errori", () => {
    expect(isTimeout(timedOut())).toBe(true);
    expect(isTimeout(new Error("Tool failed", { cause: new Error("ETIMEDOUT") }))).toBe(true);
    expect(isTimeout(new Error("Non hai accesso a questa sede."))).toBe(false);
  });

  async function run(name: string, failures: number) {
    let calls = 0;
    const t = tool(
      async () => {
        calls++;
        if (calls <= failures) throw timedOut();
        return "ok";
      },
      { name, description: "Strumento", schema: z.object({}) },
    );
    const agent = createCopilotAgent({
      model: new FakeToolCallingModel({ toolCalls: [[{ name, args: {}, id: "c1" }], []] }),
      tools: [t],
      systemPrompt: "Test",
      logToolCall: () => {},
    });
    const result = await agent.invoke({ messages: [new HumanMessage("Ciao")] });
    const reply = result.messages.find((m) => ToolMessage.isInstance(m)) as ToolMessage;
    return { calls, reply };
  }

  it("una lettura che va in timeout si ripete una volta", async () => {
    const once = await run("klokshift_list_shifts", 1);
    expect(once.calls).toBe(2);
    expect(once.reply.status).not.toBe("error");

    const twice = await run("klokshift_list_shifts", 2);
    expect(twice.calls).toBe(2); // una volta sola: poi l'errore va al modello, non alla chat
    expect(twice.reply.status).toBe("error");
    expect(String(twice.reply.content)).toMatch(/non ha risposto in tempo/);
  });

  it("una scrittura non si ripete: il manager controlla le bozze", async () => {
    const write = await run("klokshift_propose_schedule", 1);
    expect(write.calls).toBe(1);
    expect(String(write.reply.content)).toMatch(/Bozze dei turni/);
  });
});
