import { describe, expect, it } from "vitest";
import { planWeek } from "./plan.js";
import type { PlanningPerson, PlanningShift, PlanningSnapshot } from "./snapshot.js";
import { blockingOnly, validateProposal } from "./validate.js";

const SALA = "r-sala";
const CUCINA = "r-cucina";

function shift(id: string, date: string, start: string, end: string, extra: Partial<PlanningShift> = {}): PlanningShift {
  return {
    id,
    title: id,
    date,
    startsAt: `${date}T${start}:00`,
    endsAt: `${date}T${end}:00`,
    positionsTotal: 1,
    requirements: [{ roleId: SALA, count: 1 }],
    assignments: [],
    ...extra,
  };
}

const person = (name: string, roleIds: string[], extra: Partial<PlanningPerson> = {}): PlanningPerson => ({
  venueMemberId: `vm-${name}`,
  memberId: `m-${name}`,
  name,
  employmentType: "fisso",
  roleIds,
  contract: null,
  ...extra,
});

function snapshot(overrides: Partial<PlanningSnapshot> = {}): PlanningSnapshot {
  return {
    venue: { id: "v1", workspaceId: "w1", name: "Centro", rules: { minRestMinutes: 0, maxDailyMinutes: 0, maxWeeklyMinutes: 0 } },
    week: { from: "2026-12-14", to: "2026-12-20" },
    closedDates: [],
    people: [],
    shifts: [],
    commitments: [],
    absences: [],
    ...overrides,
  };
}

const who = (plan: ReturnType<typeof planWeek>) => plan.assignments.map((a) => `${a.shiftId}:${a.venueMemberId}`);

describe("planWeek", () => {
  it("copre prima il posto più difficile, così nessuno resta scoperto", () => {
    // Martedì solo Emma può (Anna è assente); mercoledì possono tutte e due.
    // Andando in ordine di data, Emma finirebbe mercoledì e martedì resterebbe vuoto.
    const snap = snapshot({
      people: [person("Anna", [SALA]), person("Emma", [SALA])],
      shifts: [shift("mer", "2026-12-16", "18:00", "23:00"), shift("mar", "2026-12-15", "18:00", "23:00")],
      absences: [{ memberId: "m-Anna", startDate: "2026-12-15", endDate: "2026-12-15", startTime: null, endTime: null, status: "approved" }],
    });
    const plan = planWeek(snap);
    expect(who(plan)).toEqual(["mar:vm-Emma", "mer:vm-Anna"]);
    expect(plan.uncovered).toEqual([]);
  });

  it("distribuisce i turni: a parità, chi ha meno ore", () => {
    const snap = snapshot({
      people: [person("Anna", [SALA]), person("Emma", [SALA])],
      shifts: [shift("lun", "2026-12-14", "18:00", "23:00"), shift("mar", "2026-12-15", "18:00", "23:00")],
    });
    const plan = planWeek(snap);
    expect(new Set(plan.assignments.map((a) => a.venueMemberId))).toEqual(new Set(["vm-Anna", "vm-Emma"]));
  });

  it("preferisce chi è più lontano dalle ore da contratto", () => {
    const snap = snapshot({
      people: [
        person("Anna", [SALA], { contract: { hours: 10, period: "week" } }),
        person("Emma", [SALA], { contract: { hours: 40, period: "week" } }),
      ],
      shifts: [shift("mar", "2026-12-15", "18:00", "23:00")],
    });
    expect(who(planWeek(snap))).toEqual(["mar:vm-Emma"]);
  });

  it("usa chi ha un avviso solo se non c'è nessun altro, e lo segnala", () => {
    const pending = { memberId: "m-Emma", startDate: "2026-12-15", endDate: "2026-12-15", startTime: null, endTime: null, status: "pending" as const };
    const both = planWeek(snapshot({ people: [person("Emma", [SALA]), person("Zoe", [SALA])], shifts: [shift("mar", "2026-12-15", "18:00", "23:00")], absences: [pending] }));
    expect(who(both)).toEqual(["mar:vm-Zoe"]);

    const onlyEmma = planWeek(snapshot({ people: [person("Emma", [SALA])], shifts: [shift("mar", "2026-12-15", "18:00", "23:00")], absences: [pending] }));
    expect(onlyEmma.assignments[0]?.warnings.map((w) => w.rule)).toEqual(["R11"]);
  });

  it("riempie solo i posti che mancano", () => {
    const snap = snapshot({
      people: [person("Anna", [SALA]), person("Emma", [SALA])],
      shifts: [shift("mar", "2026-12-15", "18:00", "23:00", {
        requirements: [{ roleId: SALA, count: 2 }],
        assignments: [{ id: "a1", venueMemberId: "vm-Anna", roleId: SALA, status: "assigned" }],
      })],
    });
    expect(who(planWeek(snap))).toEqual(["mar:vm-Emma"]);
  });

  it("dice perché un posto resta scoperto", () => {
    const snap = snapshot({
      people: [person("Emma", [SALA])],
      shifts: [shift("mar", "2026-12-15", "18:00", "23:00", { requirements: [{ roleId: CUCINA, count: 1 }] })],
    });
    expect(planWeek(snap).uncovered).toEqual([
      { shiftId: "mar", roleId: CUCINA, missing: 1, reason: "Nessuno nel team della sede ha questo ruolo." },
    ]);
  });

  it("scrive il motivo di ogni scelta", () => {
    const snap = snapshot({ people: [person("Emma", [SALA], { contract: { hours: 40, period: "week" } })], shifts: [shift("mar", "2026-12-15", "18:00", "23:00")] });
    expect(planWeek(snap, { roleNames: { [SALA]: "Sala" } }).assignments[0]?.reason).toBe(
      "Emma: ha il ruolo Sala, non ha altri impegni in quell'orario e ha 0 h su 40 h di contratto questa settimana.",
    );
  });

  it("non viola mai le regole che bloccano, ed è sempre la stessa bozza", () => {
    // Una settimana fitta: 6 persone, 2 ruoli, riposo 11 h, 40 h a settimana, turni di notte.
    const people = ["Anna", "Bea", "Carlo", "Dario", "Elia", "Fede"].map((n, i) => person(n, [i % 2 ? CUCINA : SALA, ...(i === 0 ? [CUCINA] : [])]));
    const shifts: PlanningShift[] = [];
    for (let d = 14; d <= 20; d++) {
      const date = `2026-12-${d}`;
      shifts.push(shift(`pranzo-${d}`, date, "11:00", "15:00", { requirements: [{ roleId: SALA, count: 1 }, { roleId: CUCINA, count: 1 }], positionsTotal: 2 }));
      shifts.push(shift(`cena-${d}`, date, "18:00", "23:30", { requirements: [{ roleId: SALA, count: 2 }, { roleId: CUCINA, count: 1 }], positionsTotal: 3 }));
    }
    const snap = snapshot({
      venue: { id: "v1", workspaceId: "w1", name: "Centro", rules: { minRestMinutes: 11 * 60, maxDailyMinutes: 10 * 60, maxWeeklyMinutes: 40 * 60 } },
      people,
      shifts,
    });
    const plan = planWeek(snap);
    expect(plan.assignments.length).toBeGreaterThan(20);
    expect(blockingOnly(validateProposal(snap, plan.assignments))).toEqual([]);
    expect(planWeek(snap)).toEqual(plan);
  });
});
