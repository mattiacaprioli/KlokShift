import { describe, expect, it } from "vitest";
import type { Assignment, PlanningShift, PlanningSnapshot } from "./snapshot.js";
import { blockingOnly, validateAssignment, validateProposal } from "./validate.js";

// Settimana dal lunedì 14 al domenica 20 dicembre 2026. Emma (Sala) e Luca (Cucina).
const SALA = "r-sala";
const CUCINA = "r-cucina";

function shift(id: string, date: string, start: string, end: string, extra: Partial<PlanningShift> = {}): PlanningShift {
  const endDate = end <= start ? nextDay(date) : date;
  return {
    id,
    title: id,
    date,
    startsAt: `${date}T${start}:00`,
    endsAt: `${endDate}T${end}:00`,
    positionsTotal: 2,
    requirements: [{ roleId: SALA, count: 1 }],
    assignments: [],
    ...extra,
  };
}

function nextDay(date: string) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}

function snapshot(overrides: Partial<PlanningSnapshot> = {}): PlanningSnapshot {
  return {
    venue: { id: "v1", workspaceId: "w1", name: "Centro", rules: { minRestMinutes: 0, maxDailyMinutes: 0, maxWeeklyMinutes: 0 } },
    week: { from: "2026-12-14", to: "2026-12-20" },
    closedDates: [],
    people: [
      { venueMemberId: "vm-emma", memberId: "m-emma", name: "Emma", employmentType: "fisso", roleIds: [SALA], contract: null },
      { venueMemberId: "vm-luca", memberId: "m-luca", name: "Luca", employmentType: "fisso", roleIds: [CUCINA], contract: null },
    ],
    shifts: [shift("cena-mar", "2026-12-15", "18:00", "23:00")],
    commitments: [],
    absences: [],
    ...overrides,
  };
}

const emma = (shiftId = "cena-mar", roleId: string | null = SALA): Assignment => ({ shiftId, venueMemberId: "vm-emma", roleId });
const rules = (snap: PlanningSnapshot, a: Assignment, proposed: Assignment[] = []) =>
  validateAssignment(snap, proposed, a).map((v) => v.rule);

describe("validateAssignment", () => {
  it("un'assegnazione corretta non viola niente", () => {
    expect(validateAssignment(snapshot(), [], emma())).toEqual([]);
  });

  it("R9: solo le bozze aperte di questa sede e settimana", () => {
    expect(rules(snapshot(), emma("turno-pubblicato"))).toEqual(["R9"]);
  });

  it("R1: chi non è più nella sede", () => {
    expect(rules(snapshot(), { shiftId: "cena-mar", venueMemberId: "vm-uscito", roleId: SALA })).toEqual(["R1"]);
  });

  it("R2: ruolo mancante o non richiesto", () => {
    expect(rules(snapshot(), { shiftId: "cena-mar", venueMemberId: "vm-luca", roleId: SALA })).toEqual(["R2"]);
    expect(rules(snapshot(), emma("cena-mar", null))).toEqual(["R2"]);
    expect(rules(snapshot(), emma("cena-mar", CUCINA))).toEqual(["R2"]);
  });

  it("R3: un'assenza approvata blocca, senza mai dire il tipo", () => {
    const snap = snapshot({
      absences: [{ memberId: "m-emma", startDate: "2026-12-15", endDate: "2026-12-16", startTime: null, endTime: null, status: "approved" }],
    });
    const [v] = validateAssignment(snap, [], emma());
    expect(v).toMatchObject({ rule: "R3", message: "Emma è assente in quella data." });
  });

  it("R3: un permesso di poche ore blocca solo se tocca il turno", () => {
    const permesso = (start: string, end: string) =>
      snapshot({ absences: [{ memberId: "m-emma", startDate: "2026-12-15", endDate: "2026-12-15", startTime: start, endTime: end, status: "approved" }] });
    expect(rules(permesso("09:00", "12:00"), emma())).toEqual([]);
    expect(rules(permesso("17:00", "19:00"), emma())).toEqual(["R3"]);
  });

  it("R3: un'assenza che inizia il giorno dopo tocca il turno che passa la mezzanotte", () => {
    const snap = snapshot({
      shifts: [shift("notte", "2026-12-15", "22:00", "02:00")],
      absences: [{ memberId: "m-emma", startDate: "2026-12-16", endDate: "2026-12-16", startTime: null, endTime: null, status: "approved" }],
    });
    expect(rules(snap, emma("notte"))).toEqual(["R3"]);
  });

  it("R11: un'assenza in attesa è solo un avviso", () => {
    const snap = snapshot({
      absences: [{ memberId: "m-emma", startDate: "2026-12-15", endDate: "2026-12-15", startTime: null, endTime: null, status: "pending" }],
    });
    const v = validateAssignment(snap, [], emma());
    expect(v.map((x) => x.rule)).toEqual(["R11"]);
    expect(blockingOnly(v)).toEqual([]);
  });

  it("R4: sede chiusa", () => {
    expect(rules(snapshot({ closedDates: ["2026-12-15"] }), emma())).toEqual(["R4"]);
  });

  it("R5: sovrapposto con un turno in un'altra sede", () => {
    const snap = snapshot({
      commitments: [{ memberId: "m-emma", shiftId: "altrove", venueId: "v2", startsAt: "2026-12-15T22:00:00", endsAt: "2026-12-16T01:00:00", draft: false }],
    });
    expect(rules(snap, emma())).toEqual(["R5"]);
  });

  it("R5: già assegnata al turno, anche se gli impegni non lo riportano", () => {
    const snap = snapshot({
      shifts: [shift("cena-mar", "2026-12-15", "18:00", "23:00", { assignments: [{ id: "a1", venueMemberId: "vm-emma", roleId: SALA, status: "assigned" }] })],
    });
    expect(rules(snap, emma())).toContain("R5");
  });

  it("R5: due volte nello stesso turno, anche solo tra le proposte", () => {
    expect(rules(snapshot(), emma(), [emma()])).toContain("R5");
  });

  it("R6: il riposo conta anche dopo mezzanotte", () => {
    const snap = snapshot({
      venue: { id: "v1", workspaceId: "w1", name: "Centro", rules: { minRestMinutes: 11 * 60, maxDailyMinutes: 0, maxWeeklyMinutes: 0 } },
      shifts: [shift("notte", "2026-12-15", "22:00", "02:00"), shift("pranzo-mer", "2026-12-16", "11:00", "15:00")],
    });
    const [v] = validateAssignment(snap, [emma("notte")], emma("pranzo-mer"));
    expect(v).toMatchObject({ rule: "R6", message: "Tra due turni di Emma ci sarebbero solo 9 h di riposo (minimo 11 h)." });
  });

  it("R6: con riposo 0 non c'è nessun vincolo", () => {
    const snap = snapshot({ shifts: [shift("notte", "2026-12-15", "22:00", "02:00"), shift("pranzo-mer", "2026-12-16", "08:00", "12:00")] });
    expect(rules(snap, emma("pranzo-mer"), [emma("notte")])).toEqual([]);
  });

  it("R7: le ore della settimana contano tutte le sedi", () => {
    const snap = snapshot({
      venue: { id: "v1", workspaceId: "w1", name: "Centro", rules: { minRestMinutes: 0, maxDailyMinutes: 0, maxWeeklyMinutes: 20 * 60 } },
      commitments: ["2026-12-14", "2026-12-16", "2026-12-17", "2026-12-18"].map((d, i) => ({
        memberId: "m-emma", shiftId: `v2-${i}`, venueId: "v2", startsAt: `${d}T10:00:00`, endsAt: `${d}T14:00:00`, draft: false,
      })),
    });
    // 4 × 4 h in un'altra sede + 5 h di martedì = 21 h > 20 h.
    const [v] = validateAssignment(snap, [], emma());
    expect(v).toMatchObject({ rule: "R7", message: "Emma arriverebbe a 21 h nella settimana (massimo 20 h)." });
  });

  it("R7: il turno della domenica prima non conta nella settimana", () => {
    const snap = snapshot({
      venue: { id: "v1", workspaceId: "w1", name: "Centro", rules: { minRestMinutes: 0, maxDailyMinutes: 0, maxWeeklyMinutes: 5 * 60 } },
      commitments: [{ memberId: "m-emma", shiftId: "dom-prima", venueId: "v1", startsAt: "2026-12-13T10:00:00", endsAt: "2026-12-13T18:00:00", draft: false }],
    });
    expect(rules(snap, emma())).toEqual([]);
  });

  it("R7: ore massime nel giorno", () => {
    const snap = snapshot({
      venue: { id: "v1", workspaceId: "w1", name: "Centro", rules: { minRestMinutes: 0, maxDailyMinutes: 8 * 60, maxWeeklyMinutes: 0 } },
      commitments: [{ memberId: "m-emma", shiftId: "pranzo", venueId: "v1", startsAt: "2026-12-15T11:00:00", endsAt: "2026-12-15T15:00:00", draft: false }],
    });
    expect(rules(snap, emma())).toEqual(["R7"]);
  });

  it("R8: i posti del ruolo, contando le proposte", () => {
    const snap = snapshot({ people: [...snapshot().people, { venueMemberId: "vm-anna", memberId: "m-anna", name: "Anna", employmentType: "fisso", roleIds: [SALA], contract: null }] });
    expect(rules(snap, { shiftId: "cena-mar", venueMemberId: "vm-anna", roleId: SALA }, [emma()])).toEqual(["R8"]);
  });

  it("R8: senza ruoli richiesti contano i posti totali", () => {
    const snap = snapshot({
      shifts: [shift("cena-mar", "2026-12-15", "18:00", "23:00", { requirements: [], positionsTotal: 1, assignments: [{ id: "a1", venueMemberId: "vm-luca", roleId: null, status: "assigned" }] })],
    });
    expect(rules(snap, emma("cena-mar", null))).toEqual(["R8"]);
  });

  it("R10: oltre le ore da contratto è solo un avviso", () => {
    const base = snapshot();
    const snap = snapshot({ people: [{ ...base.people[0]!, contract: { hours: 4, period: "week" } }, base.people[1]!] });
    const v = validateAssignment(snap, [], emma());
    expect(v.map((x) => x.rule)).toEqual(["R10"]);
    expect(blockingOnly(v)).toEqual([]);
  });
});

describe("validateProposal", () => {
  it("controlla ogni assegnazione con quelle che la precedono", () => {
    const snap = snapshot({ shifts: [shift("cena-mar", "2026-12-15", "18:00", "23:00", { requirements: [{ roleId: SALA, count: 2 }] })] });
    const violations = validateProposal(snap, [emma(), emma()]);
    expect(violations.map((v) => v.rule)).toEqual(["R5"]);
  });
});
