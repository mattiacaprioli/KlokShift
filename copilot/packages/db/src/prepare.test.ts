import { describe, expect, it } from "vitest";
import { createUserClient } from "./client.js";
import { findWeekTemplate, prepareWeek, PrepareError } from "./prepare.js";

describe("findWeekTemplate", () => {
  const list = [
    { id: "a", name: "Settimana normale" },
    { id: "b", name: "Estate" },
    { id: "c", name: "Estate piena" },
  ];
  it.each([
    ["a", "a"],
    ["settimana normale", "a"],
    ["il modello «Settimana Normale»", "a"],
    ["normale", "a"],
    ["ESTATE", "b"],
  ])("%s → %s", (ref, id) => expect(findWeekTemplate(list, ref)?.id).toBe(id));
  it("nome che non c'è o ambiguo: nessuno", () => {
    expect(findWeekTemplate(list, "Inverno")).toBeUndefined();
    expect(findWeekTemplate(list, "est")).toBeUndefined();
  });
});

const VENUE = "11111111-1111-4111-8111-111111111111";
const SALA = "55555555-5555-4555-8555-555555555555";
const MONDAY = "2026-12-14";

const snapshot = (shifts: unknown[]) => ({
  venue: { id: VENUE, workspaceId: "ws-1", name: "Centro", rules: { minRestMinutes: 0, maxDailyMinutes: 0, maxWeeklyMinutes: 0 } },
  week: { from: MONDAY, to: "2026-12-20" },
  closedDates: [],
  people: [{ venueMemberId: "vm-emma", memberId: "m-emma", name: "Emma", employmentType: "fisso", roleIds: [SALA], contract: null }],
  shifts,
  commitments: [],
  absences: [],
});
const DRAFT = { id: "s-mar", title: "Cena", date: "2026-12-15", startsAt: "2026-12-15T18:00:00", endsAt: "2026-12-15T23:00:00",
  positionsTotal: 1, requirements: [{ roleId: SALA, count: 1 }], assignments: [] };

function supabaseWith(shifts: unknown[]) {
  const calls: { path: string; body: unknown }[] = [];
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push({ path: url.pathname, body: init?.body ? JSON.parse(String(init.body)) : null });
    switch (url.pathname) {
      case "/rest/v1/rpc/get_my_context":
        return json({ memberships: [{ workspace_id: "ws-1", authority: "owner", status: "active",
          venues: [{ id: VENUE, name: "Centro", city: null, closed_at: null, perms: ["shifts"] }] }] });
      case "/rest/v1/rpc/copilot_planning_snapshot":
        return json(snapshot(shifts));
      case "/rest/v1/venue_roles":
        return json([{ id: SALA, name: "Sala" }]);
      case "/rest/v1/week_templates":
        return json([{ id: "w1", name: "Estate", shifts: [] }]);
      case "/rest/v1/rpc/create_copilot_proposal":
        return json("prop-1");
      default:
        return new Response("not found", { status: 404 });
    }
  };
  const supabase = createUserClient({ url: "https://test.supabase.co", publishableKey: "pk", fetch: fetch as typeof globalThis.fetch }, "t");
  return { supabase, calls };
}

describe("prepareWeek", () => {
  it("dal pulsante: la bozza nasce con source «button»", async () => {
    const { supabase, calls } = supabaseWith([DRAFT]);
    const result = await prepareWeek(supabase, { venueId: VENUE, weekStart: MONDAY, source: "button" });
    expect(result).toMatchObject({ status: "created", proposalId: "prop-1" });
    expect(calls.find((c) => c.path.endsWith("create_copilot_proposal"))?.body).toMatchObject({ p_source: "button" });
  });

  it("dalla chat non manda p_source (vale il default del database)", async () => {
    const { supabase, calls } = supabaseWith([DRAFT]);
    await prepareWeek(supabase, { venueId: VENUE, weekStart: MONDAY });
    expect(calls.find((c) => c.path.endsWith("create_copilot_proposal"))?.body).not.toHaveProperty("p_source");
  });

  it("niente turni in bozza: nessuna bozza, con il motivo", async () => {
    const { supabase, calls } = supabaseWith([]);
    expect(await prepareWeek(supabase, { venueId: VENUE, weekStart: MONDAY })).toEqual({ status: "nothing", reason: "no_draft_shifts", skipped: [] });
    expect(calls.some((c) => c.path.endsWith("create_copilot_proposal"))).toBe(false);
  });

  it("errori con un codice: sede non gestita, non lunedì, modello di settimana sconosciuto", async () => {
    const { supabase } = supabaseWith([DRAFT]);
    const code = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => (e instanceof PrepareError ? e.code : e));
    expect(await code(prepareWeek(supabase, { venueId: "99999999-9999-4999-8999-999999999999", weekStart: MONDAY }))).toBe("not_allowed");
    expect(await code(prepareWeek(supabase, { venueId: VENUE, weekStart: "2026-12-15" }))).toBe("week_start_not_monday");
    const err = await prepareWeek(supabase, { venueId: VENUE, weekStart: MONDAY, weekTemplate: "Inverno" }).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: "unknown_week_template", weekTemplateNames: ["Estate"] });
  });
});
