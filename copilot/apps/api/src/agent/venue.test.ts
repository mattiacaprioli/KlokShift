import { tool } from "@langchain/core/tools";
import { FakeToolCallingModel } from "langchain";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createCopilotAgent } from "./agent.js";
import { venueMentioned } from "./venue.js";

const HOME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

function setup(toolCalls: { name: string; args: Record<string, unknown>; id: string }[][]) {
  const seen: string[] = [];
  const listVenues = tool(async () => JSON.stringify({ venues: [{ id: OTHER, name: "Milano" }] }), {
    name: "klokshift_list_venues",
    description: "Le sedi",
    schema: z.object({}),
  });
  const listTemplates = tool(
    async ({ venueId }) => {
      seen.push(venueId);
      return "[]";
    },
    { name: "klokshift_list_week_templates", description: "Modelli", schema: z.object({ venueId: z.string() }) },
  );
  const agent = createCopilotAgent({
    model: new FakeToolCallingModel({ toolCalls: [...toolCalls, []] }),
    tools: [listVenues, listTemplates],
    systemPrompt: "s",
    venueId: HOME,
  });
  return { seen, run: () => agent.invoke({ messages: [{ role: "user", content: "Quali modelli?" }] }) };
}

const templates = (venueId: unknown, id = "t1") => ({
  name: "klokshift_list_week_templates",
  args: venueId === undefined ? {} : { venueId },
  id,
});

describe("sede della conversazione", () => {
  it.each([["vuoto", ""], ["inventato", "33333333-3333-4333-8333-333333333333"], ["non uuid", "da-buffa"], ["mancante", undefined]])(
    "venueId %s: usa la sede della conversazione",
    async (_label, venueId) => {
      const { seen, run } = setup([[templates(venueId)]]);
      await run();
      expect(seen).toEqual([HOME]);
    },
  );

  it("la sede della conversazione resta com'è", async () => {
    const { seen, run } = setup([[templates(HOME)]]);
    await run();
    expect(seen).toEqual([HOME]);
  });

  it("un'altra sede letta da list_venues si può usare", async () => {
    const { seen, run } = setup([[{ name: "klokshift_list_venues", args: {}, id: "v1" }], [templates(OTHER, "t2")]]);
    await run();
    expect(seen).toEqual([OTHER]);
  });
});

describe("sede nominata nel messaggio", () => {
  const venues = [
    { id: HOME, name: "Centro" },
    { id: OTHER, name: "Porto Vecchio" },
  ];
  it("riconosce il nome intero, senza maiuscole e accenti; non le parole a metà", () => {
    expect(venueMentioned(venues, "Chi lavora venerdì al porto vecchio?")?.id).toBe(OTHER);
    expect(venueMentioned(venues, "turni del centro")?.id).toBe(HOME);
    expect(venueMentioned(venues, "Chi lavora al portone?")).toBeNull();
  });

  it("il modello lascia la sede della conversazione, ma il manager ha detto un'altra sede: vale quella", async () => {
    const seen: string[] = [];
    const listShifts = tool(
      async ({ venueId }) => {
        seen.push(venueId);
        return "[]";
      },
      { name: "klokshift_list_shifts", description: "Turni", schema: z.object({ venueId: z.string() }) },
    );
    const agent = createCopilotAgent({
      model: new FakeToolCallingModel({ toolCalls: [[{ name: "klokshift_list_shifts", args: { venueId: HOME }, id: "s1" }], []] }),
      tools: [listShifts],
      systemPrompt: "s",
      venueId: HOME,
      venues,
      userTexts: ["Chi lavora venerdì a Porto Vecchio?"],
    });
    await agent.invoke({ messages: [{ role: "user", content: "Chi lavora venerdì a Porto Vecchio?" }] });
    expect(seen).toEqual([OTHER]);
  });
});
