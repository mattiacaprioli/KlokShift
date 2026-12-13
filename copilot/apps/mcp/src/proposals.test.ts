import { createUserClient } from "@copilot/db";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it } from "vitest";
import { findWeekTemplate } from "./proposals.js";
import { buildServer } from "./server.js";

const CENTRO = "11111111-1111-4111-8111-111111111111";
const PORTO = "22222222-2222-4222-8222-222222222222"; // solo «Ore»
const SALA = "55555555-5555-4555-8555-555555555555";
const MONDAY = "2026-12-14";
const PRANZO = "66666666-6666-4666-8666-666666666666";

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

const templateRows = [
  { id: PRANZO, name: "Pranzo", start_time: "11:00:00", end_time: "15:00:00", break_minutes: 0,
    require_confirmation: false, role_targets: [{ role_id: SALA, count: 1 }, { role_id: "ruolo-archiviato", count: 1 }] },
];

const LAST_MONDAY = "2026-12-07";
const ESTATE = "88888888-8888-4888-8888-888888888888";
const weekTemplateRows = [
  { id: ESTATE, name: "Estate", shifts: [
    { weekday: 5, title: "Cena", startTime: "18:00", endTime: "23:00", breakMinutes: 0, requireConfirmation: false,
      roleTargets: [{ roleId: SALA, count: 1 }, { roleId: "ruolo-archiviato", count: 1 }], positionsTotal: 2 },
    { weekday: 6, title: "Cena", startTime: "18:00", endTime: "23:00", breakMinutes: 0, requireConfirmation: false,
      roleTargets: [{ roleId: SALA, count: 1 }], positionsTotal: 1 },
  ] },
];

function fake(snap: unknown, weekShifts: unknown[] = [], lastWeek: unknown[] = []) {
  const calls: { path: string; body: unknown }[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    calls.push({ path: url.pathname, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (url.pathname === "/rest/v1/rpc/get_my_context") return json(context);
    if (url.pathname === "/rest/v1/rpc/copilot_planning_snapshot") return json(snap);
    if (url.pathname === "/rest/v1/venue_roles") return json([{ id: SALA, name: "Sala" }]);
    if (url.pathname === "/rest/v1/rpc/create_copilot_proposal") return json("prop-1");
    if (url.pathname === "/rest/v1/shift_templates") return json(templateRows);
    if (url.pathname === "/rest/v1/week_templates") return json(weekTemplateRows);
    // La settimana da preparare o quella da ripetere, secondo il filtro sulla data.
    if (url.pathname === "/rest/v1/shifts") return json(url.searchParams.get("date")?.includes(LAST_MONDAY) ? lastWeek : weekShifts);
    return new Response("not found", { status: 404 });
  };
  const supabase = createUserClient({ url: "https://test.supabase.co", publishableKey: "pk", fetch: fetch as typeof globalThis.fetch }, "t");
  return { supabase, calls };
}

function json(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
}

let client: Client;
async function connect(snap: unknown = snapshot(), weekShifts: unknown[] = [], lastWeek: unknown[] = []) {
  const f = fake(snap, weekShifts, lastWeek);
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

  it("dai modelli: crea i turni nei giorni detti e li riempie nella stessa bozza", async () => {
    const f = await connect(snapshot([]), [{ date: "2026-12-16", start_time: "11:00:00", end_time: "15:00:00", title: "Pranzo" }]);
    const result = await call({
      venueId: CENTRO,
      weekStart: MONDAY,
      templates: [{ templateId: PRANZO, days: ["lunedì", "mercoledì"] }],
    });
    expect(result.isError).toBeFalsy();

    const create = f.calls.find((c) => c.path === "/rest/v1/rpc/create_copilot_proposal");
    expect(create?.body).toMatchObject({
      p_payload: {
        // Mercoledì c'è già un Pranzo uguale: solo lunedì; il ruolo archiviato non passa.
        newShifts: [{ key: "n1", templateId: PRANZO, date: "2026-12-14", title: "Pranzo", roleTargets: [{ roleId: SALA, count: 1 }] }],
        assignments: [{ shiftKey: "n1", venueMemberId: "vm-emma", roleId: SALA }],
        uncovered: [],
      },
    });
    expect(result.structuredContent).toMatchObject({
      newShifts: 1,
      covered: 1,
      skipped: ["Pranzo di mercoledì 16 dicembre: C'è già un turno uguale quel giorno."],
      assignments: [{ shift: "lun 14/12 11:00–15:00 Pranzo", newShift: true, person: "Emma" }],
    });
  });

  it("i giorni sono obbligatori: senza, il modello non può inventarli", async () => {
    const f = await connect(snapshot([]));
    const result = await call({ venueId: CENTRO, weekStart: MONDAY, templates: [{ templateId: PRANZO, days: [] }] });
    expect(result.isError).toBe(true);
    expect(f.calls.some((c) => c.path.includes("create_copilot_proposal"))).toBe(false);
  });

  it("un modello di un'altra sede non passa", async () => {
    await connect(snapshot([]));
    const result = await call({
      venueId: CENTRO,
      weekStart: MONDAY,
      templates: [{ templateId: "77777777-7777-4777-8777-777777777777", days: ["lunedì"] }],
    });
    expect(result.isError).toBe(true);
  });

  it("list_shift_templates: nomi, orari e posti per ruolo", async () => {
    await connect();
    const result = await client.callTool({ name: "list_shift_templates", arguments: { venueId: CENTRO } });
    expect(result.structuredContent).toMatchObject({
      templates: [{ templateId: PRANZO, name: "Pranzo", startTime: "11:00", endTime: "15:00", positions: [{ role: "Sala", count: 1 }] }],
    });
  });

  it("come la settimana scorsa: stessi turni sette giorni dopo, persone scelte da capo", async () => {
    const last = [
      { date: "2026-12-08", title: "Cena", start_time: "18:00:00", end_time: "23:00:00", break_minutes: 30,
        require_confirmation: false, positions_total: 1, requirements: [{ role_id: SALA, count: 1 }, { role_id: "ruolo-archiviato", count: 1 }] },
    ];
    const f = await connect(snapshot([]), [], last);
    const result = await call({ venueId: CENTRO, weekStart: MONDAY, copyFromWeek: LAST_MONDAY });
    expect(result.isError).toBeFalsy();

    const create = f.calls.find((c) => c.path === "/rest/v1/rpc/create_copilot_proposal");
    expect(create?.body).toMatchObject({
      p_payload: {
        newShifts: [{ key: "n1", templateId: null, date: "2026-12-15", title: "Cena", breakMinutes: 30, roleTargets: [{ roleId: SALA, count: 1 }] }],
        assignments: [{ shiftKey: "n1", venueMemberId: "vm-emma", roleId: SALA }],
      },
    });
    expect(result.structuredContent).toMatchObject({ newShifts: 1, covered: 1 });
  });

  it("come una settimana vuota: lo dice e non crea niente", async () => {
    const f = await connect(snapshot([]), [], []);
    const result = await call({ venueId: CENTRO, weekStart: MONDAY, copyFromWeek: LAST_MONDAY });
    expect(result.structuredContent).toMatchObject({ proposalId: null });
    expect(f.calls.some((c) => c.path.includes("create_copilot_proposal"))).toBe(false);
  });

  it("copyFromWeek: un lunedì, e non la settimana stessa", async () => {
    await connect(snapshot([]));
    expect((await call({ venueId: CENTRO, weekStart: MONDAY, copyFromWeek: "2026-12-08" })).isError).toBe(true);
    expect((await call({ venueId: CENTRO, weekStart: MONDAY, copyFromWeek: MONDAY })).isError).toBe(true);
  });

  it("con un modello di settimana: i suoi turni nei giorni giusti della settimana da preparare", async () => {
    const f = await connect(snapshot([]));
    const result = await call({ venueId: CENTRO, weekStart: MONDAY, weekTemplate: "estate" });
    expect(result.isError).toBeFalsy();
    const create = f.calls.find((c) => c.path === "/rest/v1/rpc/create_copilot_proposal");
    expect(create?.body).toMatchObject({
      p_payload: {
        newShifts: [
          { key: "n1", templateId: null, date: "2026-12-18", title: "Cena", roleTargets: [{ roleId: SALA, count: 1 }] },
          { key: "n2", date: "2026-12-19" },
        ],
      },
    });
  });

  it("modello di settimana sconosciuto, o insieme a copyFromWeek: errore", async () => {
    await connect(snapshot([]));
    expect((await call({ venueId: CENTRO, weekStart: MONDAY, weekTemplate: "Inverno" })).isError).toBe(true);
    expect((await call({ venueId: CENTRO, weekStart: MONDAY, weekTemplate: ESTATE, copyFromWeek: LAST_MONDAY })).isError).toBe(true);
  });

  it("list_week_templates: nome, quanti turni e in quali giorni", async () => {
    await connect();
    const result = await client.callTool({ name: "list_week_templates", arguments: { venueId: CENTRO } });
    expect(result.structuredContent).toMatchObject({ weekTemplates: [{ name: "Estate", shifts: 2, days: "ven, sab" }] });
  });
});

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
