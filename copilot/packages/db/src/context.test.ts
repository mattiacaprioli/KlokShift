import { describe, expect, it } from "vitest";
import { createUserClient } from "./client.js";
import { getManagedVenues } from "./context.js";

// Una risposta di get_my_context con tre casi: sede con «Turni», sede senza, sede chiusa,
// più un'azienda dove la persona è solo dipendente.
const context = {
  user_id: "user-anna",
  memberships: [
    {
      workspace_id: "ws-1",
      authority: "collaborator",
      status: "active",
      venues: [
        { id: "v-centro", name: "Centro", city: "Milano", closed_at: null, perms: ["shifts", "roster", "any"] },
        { id: "v-porto", name: "Porto", city: "Genova", closed_at: null, perms: ["hours", "any"] },
        { id: "v-vecchia", name: "Vecchia", city: null, closed_at: "2026-01-01T00:00:00Z", perms: ["shifts", "any"] },
      ],
    },
    {
      workspace_id: "ws-2",
      authority: "none",
      status: "active",
      venues: [{ id: "v-altrui", name: "Altrui", city: null, closed_at: null, perms: ["shifts"] }],
    },
  ],
};

function clientAnswering(body: unknown) {
  const fetch = async () => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
  return createUserClient({ url: "https://test.supabase.co", publishableKey: "pk", fetch: fetch as typeof globalThis.fetch }, "t");
}

describe("getManagedVenues", () => {
  it("restituisce solo le sedi aperte, gestite, con il permesso chiesto", async () => {
    const venues = await getManagedVenues(clientAnswering(context), "shifts");
    expect(venues).toEqual([{ id: "v-centro", name: "Centro", city: "Milano", workspaceId: "ws-1" }]);
  });

  it("con un altro permesso cambiano le sedi", async () => {
    const venues = await getManagedVenues(clientAnswering(context), "hours");
    expect(venues.map((v) => v.id)).toEqual(["v-porto"]);
  });

  it("chi non gestisce nulla non ha sedi", async () => {
    expect(await getManagedVenues(clientAnswering({ user_id: "u", memberships: [] }), "shifts")).toEqual([]);
  });
});
