import { tool } from "@langchain/core/tools";
import { AIMessage, createAgent, createMiddleware, FakeToolCallingModel, ToolMessage } from "langchain";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createCopilotAgent, MAX_TOOL_CALLS, toolResultToText } from "./agent.js";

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
