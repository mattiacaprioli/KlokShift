import { describe, expect, it } from "vitest";
import { ChangeError, changeProposal, dayOfWeek, findPerson, type ProposalChange } from "./change.js";
import { createUserClient } from "./client.js";

const VENUE = "11111111-1111-4111-8111-111111111111";
const SALA = "55555555-5555-4555-8555-555555555555";
const BAR = "66666666-6666-4666-8666-666666666666";
const MONDAY = "2026-12-14";

describe("dayOfWeek e findPerson", () => {
  it("il giorno dal nome, con o senza accento, o dalla data della settimana", () => {
    expect(dayOfWeek(MONDAY, "martedì")).toBe("2026-12-15");
    expect(dayOfWeek(MONDAY, "Martedi 15")).toBe("2026-12-15");
    expect(dayOfWeek(MONDAY, "dom")).toBe("2026-12-20");
    expect(dayOfWeek(MONDAY, "2026-12-18")).toBe("2026-12-18");
    expect(dayOfWeek(MONDAY, "2026-12-21")).toBeNull();
    expect(dayOfWeek(MONDAY, "ieri")).toBeNull();
  });

  it("la persona dal nome intero, o da un nome solo se è unico", () => {
    const people = [{ name: "Carlo Bianchi" }, { name: "Andrea Rossi" }, { name: "Andrea Verdi" }];
    expect(findPerson(people, "carlo")).toEqual({ name: "Carlo Bianchi" });
    expect(findPerson(people, "Andrea Verdi")).toEqual({ name: "Andrea Verdi" });
    expect(findPerson(people, "Andrea")).toHaveLength(2);
    expect(findPerson(people, "Luca")).toEqual([]);
  });
});

const person = (id: string, name: string, roleIds: string[]) => ({
  venueMemberId: `vm-${id}`, memberId: `m-${id}`, name, employmentType: "fisso", roleIds, contract: null,
});
const snapshot = {
  venue: { id: VENUE, workspaceId: "ws-1", name: "Centro", rules: { minRestMinutes: 0, maxDailyMinutes: 0, maxWeeklyMinutes: 0 } },
  week: { from: MONDAY, to: "2026-12-20" },
  closedDates: [],
  people: [person("andrea", "Andrea", [SALA]), person("carlo", "Carlo", [SALA]), person("emma", "Emma", [BAR])],
  shifts: [{ id: "s-mar", title: "Cena", date: "2026-12-15", startsAt: "2026-12-15T18:00:00", endsAt: "2026-12-15T23:00:00",
    positionsTotal: 2, requirements: [{ roleId: SALA, count: 1 }, { roleId: BAR, count: 1 }], assignments: [] }],
  commitments: [],
  absences: [{ memberId: "m-carlo", startDate: "2026-12-17", endDate: "2026-12-17", startTime: null, endTime: null, status: "approved" }],
};
const payload = {
  newShifts: [{ key: "n1", templateId: null, date: "2026-12-17", title: "Pranzo", startTime: "11:00", endTime: "15:00",
    breakMinutes: 0, requireConfirmation: false, roleTargets: [{ roleId: SALA, count: 1 }], positionsTotal: 1 }],
  assignments: [
    { shiftId: "s-mar", venueMemberId: "vm-andrea", roleId: SALA, reason: "Andrea: libero.", warnings: [] },
    { shiftKey: "n1", venueMemberId: "vm-andrea", roleId: SALA, reason: "Andrea: libero.", warnings: [] },
  ],
  uncovered: [{ shiftId: "s-mar", roleId: BAR, missing: 1, reason: "Nessuno libero con questo ruolo." }],
};

function supabaseWith(pending: unknown = { id: "p-1", week_start: MONDAY, payload }) {
  const created: unknown[] = [];
  const reads: string[] = [];
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    switch (url.pathname) {
      case "/rest/v1/rpc/get_my_context":
        return json({ memberships: [{ workspace_id: "ws-1", authority: "owner", status: "active",
          venues: [{ id: VENUE, name: "Centro", city: null, closed_at: null, perms: ["shifts"] }] }] });
      case "/rest/v1/ai_proposals":
        reads.push(url.search);
        return json(pending ? [pending] : []);
      case "/rest/v1/rpc/copilot_planning_snapshot":
        return json(snapshot);
      case "/rest/v1/venue_roles":
        return json([{ id: SALA, name: "Sala" }, { id: BAR, name: "Barman" }]);
      case "/rest/v1/rpc/create_copilot_proposal":
        created.push(JSON.parse(String(init?.body)).p_payload);
        return json("p-2");
      default:
        return new Response("not found", { status: 404 });
    }
  };
  const supabase = createUserClient({ url: "https://test.supabase.co", publishableKey: "pk", fetch: fetch as typeof globalThis.fetch }, "t");
  return { supabase, created, reads };
}

const code = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => (e instanceof ChangeError ? [e.code, ...e.details] : e));

describe("changeProposal", () => {
  it("«Carlo al posto di Andrea martedì»: nuova versione con Carlo, stesso ruolo, il resto uguale", async () => {
    const { supabase, created } = supabaseWith();
    const result = await changeProposal(supabase, { venueId: VENUE, weekStart: MONDAY, changes: [{ person: "Carlo", day: "martedì", replace: "Andrea" }] });
    expect(result).toMatchObject({ proposalId: "p-2", covered: 2, uncoveredPositions: 1 });
    expect(result.changes).toEqual(["Carlo al posto di Andrea (Sala) · martedì 15 dicembre, Cena 18:00–23:00"]);

    // Un «turno» che non c'è (il modello ci ha messo la data): non filtra.
    const again = await changeProposal(supabase, {
      venueId: VENUE,
      weekStart: MONDAY,
      changes: [{ person: "Carlo", day: "martedì", replace: "Andrea", shift: "15 dicembre" }],
    });
    expect(again.changes).toHaveLength(1);

    // Un turno detto che non è quello della persona da sostituire: conta la persona.
    const other = await changeProposal(supabase, {
      venueId: VENUE,
      weekStart: MONDAY,
      changes: [{ person: "andrea", day: "giovedì", remove: true, shift: "18:00" }],
    });
    expect(other.changes[0]).toMatch(/Pranzo/);
    expect(created[0]).toMatchObject({
      newShifts: payload.newShifts,
      assignments: [
        { shiftKey: "n1", venueMemberId: "vm-andrea" },
        { shiftId: "s-mar", venueMemberId: "vm-carlo", roleId: SALA, reason: "Scelta del manager, al posto di Andrea." },
      ],
      uncovered: [{ shiftId: "s-mar", roleId: BAR, missing: 1, reason: "Nessuno libero con questo ruolo." }],
    });
  });

  it("«togli Andrea da giovedì»: il posto torna scoperto", async () => {
    const { supabase, created } = supabaseWith();
    const result = await changeProposal(supabase, { venueId: VENUE, weekStart: MONDAY, changes: [{ person: "andrea", day: "giovedì", remove: true }] });
    expect(result.uncoveredPositions).toBe(2);
    expect(created[0]).toMatchObject({
      assignments: [{ shiftId: "s-mar" }],
      uncovered: expect.arrayContaining([{ shiftKey: "n1", roleId: SALA, missing: 1, reason: "Posto lasciato libero dal manager." }]),
    });
  });

  it("«metti Emma martedì»: il posto libero del suo ruolo", async () => {
    const { supabase, created } = supabaseWith();
    // Senza settimana: l'ultima bozza da decidere della sede.
    const result = await changeProposal(supabase, { venueId: VENUE, changes: [{ person: "Emma", day: "martedì" }] });
    expect(result).toMatchObject({ covered: 3, uncoveredPositions: 0 });
    expect(created[0]).toMatchObject({ uncovered: [] });
  });

  it("i no, con quello che serve per chiedere", async () => {
    const { supabase, created } = supabaseWith();
    const change = (input: Partial<ProposalChange>) =>
      code(changeProposal(supabase, { venueId: VENUE, weekStart: MONDAY, changes: [{ person: "Carlo", day: "martedì", ...input }] }));
    expect(await change({ person: "Luca" })).toEqual(["unknown_person", "Luca", "Andrea", "Carlo", "Emma"]);
    expect(await change({})).toEqual(["no_open_slot", "Cena 18:00–23:00"]); // il posto da Sala è già di Andrea
    expect(await change({ day: "giovedì", replace: "Andrea" })).toEqual(["rule_violation", expect.stringMatching(/assente/)]);
    expect(await change({ remove: true })).toEqual(["not_in_proposal", "Carlo"]);
    expect(await change({ day: "ieri" })).toEqual(["unknown_day", "ieri"]);
    expect(created).toEqual([]);
  });

  it("più modifiche insieme: una sola versione nuova; se una non va, nessuna", async () => {
    const { supabase, created } = supabaseWith();
    const both = await changeProposal(supabase, {
      venueId: VENUE,
      weekStart: MONDAY,
      changes: [
        { person: "Carlo", day: "martedì", replace: "Andrea" },
        { person: "Emma", day: "martedì" },
      ],
    });
    expect(both).toMatchObject({ covered: 3, uncoveredPositions: 0 });
    expect(both.changes).toHaveLength(2);
    expect(created).toHaveLength(1);

    const err = await code(
      changeProposal(supabase, {
        venueId: VENUE,
        weekStart: MONDAY,
        changes: [{ person: "Emma", day: "martedì" }, { person: "Luca", day: "martedì" }],
      }),
    );
    expect(err).toEqual(expect.arrayContaining(["unknown_person"]));
    expect(created).toHaveLength(1);
  });

  it("senza settimana, una data nella modifica sceglie la bozza di quella settimana", async () => {
    const { supabase, reads } = supabaseWith();
    await changeProposal(supabase, { venueId: VENUE, changes: [{ person: "Emma", day: "2026-12-15" }] });
    expect(reads[0]).toContain("week_start=eq.2026-12-14");
    await changeProposal(supabase, { venueId: VENUE, changes: [{ person: "Emma", day: "martedì" }] });
    expect(reads[1]).not.toContain("week_start=eq");
  });

  it("senza una bozza da decidere non inventa niente", async () => {
    const { supabase } = supabaseWith(null);
    expect(await code(changeProposal(supabase, { venueId: VENUE, weekStart: MONDAY, changes: [{ person: "Carlo", day: "martedì" }] }))).toEqual([
      "no_pending_proposal",
    ]);
  });
});
