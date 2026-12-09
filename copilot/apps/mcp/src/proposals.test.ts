import { createUserClient } from "@copilot/db";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it } from "vitest";
import { buildServer } from "./server.js";

const CENTRO = "11111111-1111-4111-8111-111111111111";
const PORTO = "22222222-2222-4222-8222-222222222222"; // solo «Ore»
const SALA = "55555555-5555-4555-8555-555555555555";
const MONDAY = "2026-12-14";

const context = {
  user_id: "user-anna",
  memberships: [{
    workspace_id: "ws-1", authority: "collaborator", status: "active",
    venues: [
      { id: CENTRO, name: "Centro", city: "Milano", closed_at: null, perms: ["shifts", "roster", "any"] },
      { id: PORTO, name: "Porto", city: "Genova", closed_at: null, perms: ["hours", "any"] },
    ],
  }],
};

const snapshot = (shifts = [
  { id: "s-mar", title: "Cena", date: "2026-12-15", startsAt: "2026-12-15T18:00:00", endsAt: "2026-12-15T23:00:00",
    positionsTotal: 2, requirements: [{ roleId: SALA, count: 2 }], assignments: [] },
]) => ({
  venue: { id: CENTRO, workspaceId: "ws-1", name: "Centro", rules: { minRestMinutes: 0, maxDailyMinutes: 0, maxWeeklyMinutes: 0 } },
  week: { from: MONDAY, to: "2026-12-20" },
  closedDates: [],
  people: [{ venueMemberId: "vm-emma", memberId: "m-emma", name: "Emma", employmentType: "fisso", roleIds: [SALA], contract: null }],
  shifts,
  commitments: [],
  absences: [],
});

function fake(snap: unknown) {
  const calls: { path: string; body: unknown }[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    calls.push({ path: url.pathname, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (url.pathname === "/rest/v1/rpc/get_my_context") return json(context);
    if (url.pathname === "/rest/v1/rpc/copilot_planning_snapshot") return json(snap);
    if (url.pathname === "/rest/v1/venue_roles") return json([{ id: SALA, name: "Sala" }]);
    if (url.pathname === "/rest/v1/rpc/create_copilot_proposal") return json("prop-1");
    return new Response("not found", { status: 404 });
  };
  const supabase = createUserClient({ url: "https://test.supabase.co", publishableKey: "pk", fetch: fetch as typeof globalThis.fetch }, "t");
  return { supabase, calls };
}

function json(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
}

let client: Client;
async function connect(snap: unknown = snapshot()) {
  const f = fake(snap);
  const server = buildServer({ userId: "user-anna", token: "t" }, f.supabase);
  const [c, s] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: "test", version: "1.0.0" });
  await Promise.all([server.connect(s), client.connect(c)]);
  return f;
}
afterEach(async () => {
  await client?.close();
});

const call = (args: Record<string, unknown>) => client.callTool({ name: "propose_schedule", arguments: args });

describe("propose_schedule", () => {
  it("crea la bozza con il pianificatore e la salva, senza toccare i turni", async () => {
    const f = await connect();
    const result = await call({ venueId: CENTRO, weekStart: MONDAY });
    expect(result.isError).toBeFalsy();

    const create = f.calls.find((c) => c.path === "/rest/v1/rpc/create_copilot_proposal");
    expect(create?.body).toMatchObject({
      p_venue: CENTRO,
      p_week_start: MONDAY,
      p_payload: {
        assignments: [{ shiftId: "s-mar", venueMemberId: "vm-emma", roleId: SALA }],
        uncovered: [{ shiftId: "s-mar", roleId: SALA, missing: 1 }],
      },
    });
    // Nessuna scrittura sui turni: solo letture e la bozza.
    expect(f.calls.map((c) => c.path).filter((p) => /shift_assignments|apply_copilot/.test(p))).toEqual([]);

    expect(result.structuredContent).toMatchObject({
      proposalId: "prop-1",
      covered: 1,
      uncoveredPositions: 1,
      assignments: [{ shift: "mar 15/12 18:00–23:00 Cena", person: "Emma", role: "Sala" }],
    });
  });

  it("su una sede senza «Turni» rifiuta senza leggere niente", async () => {
    const f = await connect();
    const result = await call({ venueId: PORTO, weekStart: MONDAY });
    expect(result.isError).toBe(true);
    expect(f.calls.some((c) => c.path.includes("snapshot"))).toBe(false);
  });

  it("weekStart deve essere un lunedì", async () => {
    await connect();
    expect((await call({ venueId: CENTRO, weekStart: "2026-12-15" })).isError).toBe(true);
  });

  it("senza turni in bozza non crea niente e lo dice", async () => {
    const f = await connect(snapshot([]));
    const result = await call({ venueId: CENTRO, weekStart: MONDAY });
    expect(result.structuredContent).toMatchObject({ proposalId: null });
    expect(f.calls.some((c) => c.path.includes("create_copilot_proposal"))).toBe(false);
  });
});
