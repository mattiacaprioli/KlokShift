import { describe, expect, it } from "vitest";
import { createUserClient } from "./client.js";
import { findReplacements, ReplacementError, type FindReplacementsInput } from "./replacements.js";

// US-09: chi può coprire un posto. Sabato 19 dicembre, Cena pubblicata: Andrea in sala, Emma al bar.

const VENUE = "11111111-1111-4111-8111-111111111111";
const SALA = "55555555-5555-4555-8555-555555555555";
const BAR = "66666666-6666-4666-8666-666666666666";
const SATURDAY = "2026-12-19";

const person = (id: string, name: string, roleIds: string[], contract: number | null = null) => ({
  venueMemberId: `vm-${id}`,
  memberId: `m-${id}`,
  name,
  employmentType: "fisso",
  roleIds,
  contract: contract === null ? null : { hours: contract, period: "week" },
});
const commitment = (id: string, shiftId: string, date: string, start: string, end: string, venueId = VENUE) => ({
  memberId: `m-${id}`, shiftId, venueId, startsAt: `${date}T${start}:00`, endsAt: `${date}T${end}:00`, draft: false,
});
const snapshot = {
  venue: { id: VENUE, workspaceId: "ws-1", name: "Centro", rules: { minRestMinutes: 0, maxDailyMinutes: 0, maxWeeklyMinutes: 0 } },
  week: { from: "2026-12-14", to: "2026-12-20" },
  closedDates: [],
  people: [
    person("andrea", "Andrea Rossi", [SALA], 40),
    person("carlo", "Carlo Bianchi", [SALA], 40),
    person("dario", "Dario Neri", [SALA], 20),
    person("fabio", "Fabio Gallo", [SALA]),
    person("gino", "Gino Riva", [SALA]),
    person("emma", "Emma Costa", [BAR]),
  ],
  shifts: [],
  commitments: [
    commitment("andrea", "s-cena", SATURDAY, "18:00", "23:00"),
    commitment("emma", "s-cena", SATURDAY, "18:00", "23:00"),
    // Carlo ha già 32 ore nella settimana (4 turni da 8).
    ...["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17"].map((d, i) => commitment("carlo", `c-${i}`, d, "09:00", "17:00")),
    // Gino lavora in un'altra sede alla stessa ora.
    commitment("gino", "altrove", SATURDAY, "17:00", "22:00", "other-venue"),
  ],
  absences: [{ memberId: "m-fabio", startDate: SATURDAY, endDate: SATURDAY, startTime: null, endTime: null, status: "approved" }],
};
const cena = {
  id: "s-cena", date: SATURDAY, start_time: "18:00:00", end_time: "23:00:00", title: "Cena", published_at: "2026-12-10T10:00:00Z",
  positions_total: 2,
  requirements: [{ role_id: SALA, count: 1 }, { role_id: BAR, count: 1 }],
  assignments: [
    { id: "a1", venue_member_id: "vm-andrea", role_id: SALA, status: "confirmed" },
    { id: "a2", venue_member_id: "vm-emma", role_id: BAR, status: "assigned" },
  ],
};

function supabaseWith(shifts: unknown[] = [cena], pending: unknown[] = []) {
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
  const fetch = async (input: RequestInfo | URL) => {
    switch (new URL(String(input)).pathname) {
      case "/rest/v1/rpc/get_my_context":
        return json({ memberships: [{ workspace_id: "ws-1", authority: "owner", status: "active",
          venues: [{ id: VENUE, name: "Centro", city: null, closed_at: null, perms: ["shifts"] }] }] });
      case "/rest/v1/rpc/copilot_planning_snapshot":
        return json(snapshot);
      case "/rest/v1/shifts":
        return json(shifts);
      case "/rest/v1/venue_roles":
        return json([{ id: SALA, name: "Sala" }, { id: BAR, name: "Bar" }]);
      case "/rest/v1/ai_proposals":
        return json(pending);
      default:
        return new Response("not found", { status: 404 });
    }
  };
  return createUserClient({ url: "https://test.supabase.co", publishableKey: "pk", fetch: fetch as typeof globalThis.fetch }, "t");
}

const find = (input: Partial<FindReplacementsInput>, shifts?: unknown[], pending?: unknown[]) =>
  findReplacements(supabaseWith(shifts, pending), { venueId: VENUE, date: SATURDAY, ...input });
const code = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => (e instanceof ReplacementError ? [e.code, ...e.details] : e));

describe("findReplacements", () => {
  it("«chi sostituisce Andrea sabato?»: chi ha il ruolo e passa le regole, prima chi è più lontano dal contratto", async () => {
    const result = await find({ person: "Andrea" });
    expect(result).toMatchObject({
      shift: "sabato 19 dicembre, Cena 18:00–23:00",
      published: true,
      role: "Sala",
      replacing: "Andrea Rossi",
    });
    // Dario: 0 su 20 ore. Carlo: 32 su 40. Emma (bar) non ha il ruolo e Andrea è chi lascia il posto.
    expect(result.candidates).toEqual([
      { name: "Dario Neri", weekHours: "0 h", contractHours: "20 h", warnings: [] },
      { name: "Carlo Bianchi", weekHours: "32 h", contractHours: "40 h", warnings: [] },
    ]);
    expect(result.unavailable).toEqual([
      { name: "Fabio Gallo", reason: "Fabio Gallo è assente in quella data." },
      { name: "Gino Riva", reason: "Gino Riva ha già un turno che si sovrappone." },
    ]);
  });

  it("niente nomi di persone sbagliate né turni che non ci sono", async () => {
    expect(await code(find({ person: "Zeno" }))).toEqual(["unknown_person", "Zeno"]);
    expect(await code(find({ person: "Dario" }))).toEqual(["not_on_shift", "Dario Neri", "Cena 18:00–23:00"]);
    expect(await code(find({}, []))).toEqual(["no_shift", "sabato 19 dicembre"]);
    // Il turno è pieno e il manager non ha detto chi sostituire.
    expect(await code(find({}))).toEqual(["shift_full", "Cena 18:00–23:00"]);
  });

  it("due turni quel giorno: quello della persona, o il manager sceglie", async () => {
    const pranzo = { ...cena, id: "s-pranzo", title: "Pranzo", start_time: "11:00:00", end_time: "15:00:00", assignments: [] };
    expect(await code(find({}, [pranzo, cena]))).toEqual(["which_shift", "Pranzo 11:00–15:00", "Cena 18:00–23:00"]);
    expect((await find({ person: "Andrea" }, [pranzo, cena])).shift).toMatch(/Cena/);
    // Pranzo con posti liberi: nessuno da sostituire, si cerca chi lo copre.
    const open = await find({ shift: "pranzo", role: "sala" }, [pranzo, cena]);
    expect(open).toMatchObject({ role: "Sala", replacing: null });
    expect(open.candidates.map((c) => c.name)).toContain("Andrea Rossi");
    expect(await code(find({ shift: "pranzo" }, [pranzo, cena]))).toEqual(["which_role", "Sala", "Bar"]);
  });

  it("turno in bozza: stessi candidati, e lo dice", async () => {
    const result = await find({ person: "Andrea" }, [{ ...cena, published_at: null }]);
    expect(result.published).toBe(false);
    expect(result.candidates.map((c) => c.name)).toEqual(["Dario Neri", "Carlo Bianchi"]);
  });

  it("turno senza ruoli: chi sostituisce non deve avere il ruolo di chi lascia", async () => {
    const free = { ...cena, requirements: [], positions_total: 2 };
    const result = await find({ person: "Andrea" }, [free]);
    expect(result.role).toBeNull();
    // Senza ruoli richiesti anche chi non è di sala può coprire (Emma è già nel turno).
    expect(result.candidates.map((c) => c.name)).toEqual(["Dario Neri", "Carlo Bianchi"]);
  });
});
