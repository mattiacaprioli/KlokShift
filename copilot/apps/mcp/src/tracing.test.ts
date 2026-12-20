import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { context, SpanStatusCode, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { InMemorySpanExporter, SimpleSpanProcessor, TracerProvider } from "@opentelemetry/sdk-trace";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { fail, ok } from "./result.js";
import { traceTools } from "./tracing.js";

const exporter = new InMemorySpanExporter();

beforeAll(() => {
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  trace.setGlobalTracerProvider(new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter })] }));
});
afterAll(() => {
  trace.disable();
  context.disable();
});

describe("traceTools", () => {
  it("uno span per strumento, con l'esito e senza argomenti né risultati", async () => {
    const server = traceTools(new McpServer({ name: "t", version: "0" }));
    server.registerTool("list_staff", { inputSchema: { role: z.string() } }, async () => ok({ staff: [{ name: "Giulia Rossi" }] }));
    server.registerTool("get_worked_hours", { inputSchema: {} }, async () => fail("Non hai accesso a questa sede."));

    const client = new Client({ name: "test", version: "0" });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(a), client.connect(b)]);
    await client.callTool({ name: "list_staff", arguments: { role: "Bar" } });
    await client.callTool({ name: "get_worked_hours", arguments: {} });

    const spans = exporter.getFinishedSpans();
    const staff = spans.find((s) => s.name === "tools/call list_staff")!;
    const hours = spans.find((s) => s.name === "tools/call get_worked_hours")!;
    expect(staff.attributes).toEqual({ "mcp.method.name": "tools/call", "gen_ai.tool.name": "list_staff", "copilot.tool.ok": true });
    expect(hours.attributes["copilot.tool.ok"]).toBe(false);
    expect(hours.status.code).toBe(SpanStatusCode.ERROR);
  });
});
