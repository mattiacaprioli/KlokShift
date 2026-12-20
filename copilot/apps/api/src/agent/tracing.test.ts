import type { SseEvent } from "@copilot/contracts";
import { tool } from "@langchain/core/tools";
import { context, SpanStatusCode, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { InMemorySpanExporter, SimpleSpanProcessor, TracerProvider, type ReadableSpan } from "@opentelemetry/sdk-trace";
import { FakeToolCallingModel } from "langchain";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { streamCopilotReply } from "./stream.js";

// Le tracce di una risposta: chi è figlio di chi, quali attributi, e soprattutto cosa NON c'è.

const exporter = new InMemorySpanExporter();

beforeAll(() => {
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  trace.setGlobalTracerProvider(new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter })] }));
});
afterEach(() => exporter.reset());
afterAll(() => {
  trace.disable();
  context.disable();
});

const TEXT = "Chi lavora sabato? Giulia Rossi c'è?";
const listShifts = tool(async () => JSON.stringify({ shifts: [{ day: "sabato 19 dicembre", people: [{ name: "Giulia Rossi" }] }] }), {
  name: "klokshift_list_shifts",
  description: "Turni",
  schema: z.object({ from: z.string() }),
});
const input = { conversationId: "conv-1", venueId: "v1", history: [], text: TEXT, token: "token-di-anna", signal: new AbortController().signal };

async function run(deps: Parameters<typeof streamCopilotReply>[1]) {
  const events: SseEvent[] = [];
  for await (const e of streamCopilotReply(input, deps)) events.push(e);
  return events;
}
const openTools = async () => ({ tools: [listShifts], close: async () => {} });
const byName = (spans: ReadableSpan[], name: string) => spans.filter((s) => s.name.startsWith(name));

describe("tracce di una risposta", () => {
  it("copilot.reply con sotto le chiamate al modello e agli strumenti", async () => {
    const model = new FakeToolCallingModel({ toolCalls: [[{ name: "klokshift_list_shifts", args: { from: "2026-12-19" }, id: "c1" }], []] });
    await run({ model, openTools });

    const spans = exporter.getFinishedSpans();
    const [reply] = byName(spans, "copilot.reply");
    expect(reply.attributes).toMatchObject({
      "gen_ai.conversation.id": "conv-1",
      "copilot.venue_id": "v1",
      "copilot.outcome": "answered",
      "copilot.retry": false,
      "copilot.tool_calls": 1,
    });

    const id = reply.spanContext().spanId;
    const [toolSpan] = byName(spans, "execute_tool klokshift_list_shifts");
    expect(toolSpan.parentSpanContext?.spanId).toBe(id);
    expect(toolSpan.attributes).toMatchObject({ "gen_ai.tool.name": "klokshift_list_shifts", "copilot.tool.ok": true });

    const chats = byName(spans, "chat ");
    expect(chats).toHaveLength(2); // chiede lo strumento, poi risponde
    expect(chats.every((s) => s.parentSpanContext?.spanId === id)).toBe(true);
    expect(chats[0].attributes["copilot.tool_calls"]).toBe(1);
  });

  it("nessun testo nelle tracce: né la domanda, né i dati, né gli argomenti", async () => {
    const model = new FakeToolCallingModel({ toolCalls: [[{ name: "klokshift_list_shifts", args: { from: "2026-12-19" }, id: "c1" }], []] });
    await run({ model, openTools });

    const values = exporter.getFinishedSpans().flatMap((s) => Object.values(s.attributes).map(String));
    for (const secret of ["Giulia", "sabato", "2026-12-19", "token-di-anna"]) {
      expect(values.some((v) => v.includes(secret))).toBe(false);
    }
  });

  it("server MCP irraggiungibile: esito mcp_unavailable e span in errore", async () => {
    const model = new FakeToolCallingModel({ toolCalls: [[]] });
    await run({
      model,
      openTools: async () => {
        throw new Error("ECONNREFUSED");
      },
    });

    const [reply] = byName(exporter.getFinishedSpans(), "copilot.reply");
    expect(reply.attributes["copilot.outcome"]).toBe("mcp_unavailable");
    expect(reply.status.code).toBe(SpanStatusCode.ERROR);
    expect(reply.attributes["error.type"]).toBe("Error");
  });

  it("strumento che fallisce: span in errore, la risposta va avanti", async () => {
    const broken = tool(
      async () => {
        throw new Error("giù");
      },
      { name: "klokshift_list_shifts", description: "Turni", schema: z.object({ from: z.string() }) },
    );
    const model = new FakeToolCallingModel({ toolCalls: [[{ name: "klokshift_list_shifts", args: { from: "2026-12-19" }, id: "c1" }], []] });
    const events = await run({ model, openTools: async () => ({ tools: [broken], close: async () => {} }) });

    expect(events.at(-1)).toEqual({ type: "done" });
    const [toolSpan] = byName(exporter.getFinishedSpans(), "execute_tool");
    expect(toolSpan.attributes["copilot.tool.ok"]).toBe(false);
    expect(toolSpan.status.code).toBe(SpanStatusCode.ERROR);
  });
});
