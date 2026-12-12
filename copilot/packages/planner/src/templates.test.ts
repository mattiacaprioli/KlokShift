import { describe, expect, it } from "vitest";
import { planWeek } from "./plan.js";
import type { PlanningSnapshot } from "./snapshot.js";
import { expandTemplates, newShiftsFor, type ShiftTemplate, type SourceShift, UnknownTemplateError } from "./templates.js";

const WEEK = "2026-12-14"; // lunedì

const pranzo: ShiftTemplate = {
  id: "t-pranzo",
  name: "Pranzo",
  startTime: "11:00",
  endTime: "15:00",
  breakMinutes: 0,
  requireConfirmation: false,
  roleTargets: [{ roleId: "r-sala", count: 2 }],
};
const notte: ShiftTemplate = { ...pranzo, id: "t-notte", name: "Notte", startTime: "22:00", endTime: "02:00", roleTargets: [] };

const expand = (over: Partial<Parameters<typeof expandTemplates>[0]> = {}) =>
  expandTemplates({ weekStart: WEEK, templates: [pranzo, notte], plan: [], closedDates: [], existing: [], ...over });

describe("expandTemplates", () => {
  it("modello + giorni diventano turni della settimana, con una chiave", () => {
    const out = expand({ plan: [{ templateId: "t-pranzo", days: [5, 1, 1] }] });
    expect(out.newShifts.map((s) => [s.key, s.date, s.title, s.startTime])).toEqual([
      ["n1", "2026-12-14", "Pranzo", "11:00"],
      ["n2", "2026-12-18", "Pranzo", "11:00"],
    ]);
    expect(out.planningShifts[0]).toMatchObject({
      id: "n1",
      startsAt: "2026-12-14T11:00:00",
      endsAt: "2026-12-14T15:00:00",
      positionsTotal: 2,
      requirements: [{ roleId: "r-sala", count: 2 }],
      assignments: [],
    });
  });

  it("un turno di notte finisce il giorno dopo; senza ruoli ha un posto", () => {
    const [shift] = expand({ plan: [{ templateId: "t-notte", days: [7] }] }).planningShifts;
    expect(shift).toMatchObject({ date: "2026-12-20", endsAt: "2026-12-21T02:00:00", positionsTotal: 1 });
  });

  it("salta i giorni chiusi e i turni che ci sono già, e dice perché", () => {
    const out = expand({
      plan: [{ templateId: "t-pranzo", days: [1, 2, 3] }],
      closedDates: ["2026-12-15"],
      existing: [{ date: "2026-12-16", startTime: "11:00", endTime: "15:00", title: "pranzo " }],
    });
    expect(out.newShifts.map((s) => s.date)).toEqual(["2026-12-14"]);
    expect(out.skipped).toEqual([
      { templateName: "Pranzo", date: "2026-12-15", reason: "La sede è chiusa quel giorno." },
      { templateName: "Pranzo", date: "2026-12-16", reason: "C'è già un turno uguale quel giorno." },
    ]);
  });

  it("lo stesso modello chiesto due volte non raddoppia i turni", () => {
    const out = expand({ plan: [{ templateId: "t-pranzo", days: [1] }, { templateId: "t-pranzo", days: [1] }] });
    expect(out.newShifts).toHaveLength(1);
    expect(out.skipped).toHaveLength(1);
  });

  it("un modello che non c'è è un errore, non un turno inventato", () => {
    expect(() => expand({ plan: [{ templateId: "t-boh", days: [1] }] })).toThrow(UnknownTemplateError);
  });

  it("il pianificatore riempie i turni nuovi come gli altri", () => {
    const { planningShifts } = expand({ plan: [{ templateId: "t-pranzo", days: [1] }] });
    const snapshot: PlanningSnapshot = {
      venue: { id: "v", workspaceId: "w", name: "Centro", rules: { minRestMinutes: 0, maxDailyMinutes: 0, maxWeeklyMinutes: 0 } },
      week: { from: WEEK, to: "2026-12-20" },
      closedDates: [],
      people: [
        { venueMemberId: "vm-emma", memberId: "m-emma", name: "Emma", employmentType: "fisso", roleIds: ["r-sala"], contract: null },
      ],
      shifts: planningShifts,
      commitments: [],
      absences: [],
    };
    const plan = planWeek(snapshot);
    expect(plan.assignments).toEqual([expect.objectContaining({ shiftId: "n1", venueMemberId: "vm-emma", roleId: "r-sala" })]);
    expect(plan.uncovered).toEqual([expect.objectContaining({ shiftId: "n1", roleId: "r-sala", missing: 1 })]);
  });
});

describe("newShiftsFor: come un'altra settimana", () => {
  const LAST = "2026-12-07";
  const cena = (date: string, over: Partial<SourceShift> = {}): SourceShift => ({
    date,
    title: "Cena",
    startTime: "18:00",
    endTime: "23:00",
    breakMinutes: 30,
    requireConfirmation: false,
    roleTargets: [{ roleId: "r-sala", count: 2 }],
    positionsTotal: 2,
    ...over,
  });

  it("stessi turni, stesso giorno della settimana, sette giorni dopo", () => {
    const out = newShiftsFor({
      weekStart: WEEK,
      closedDates: [],
      existing: [],
      copyFrom: { weekStart: LAST, shifts: [cena("2026-12-12"), cena("2026-12-08", { title: "Pranzo", startTime: "11:00", endTime: "15:00" })] },
    });
    expect(out.newShifts.map((s) => [s.key, s.date, s.title, s.templateId, s.breakMinutes])).toEqual([
      ["n1", "2026-12-15", "Pranzo", null, 30],
      ["n2", "2026-12-19", "Cena", null, 30],
    ]);
    expect(out.planningShifts[1]).toMatchObject({ positionsTotal: 2, requirements: [{ roleId: "r-sala", count: 2 }] });
  });

  it("un turno senza ruoli tiene i suoi posti", () => {
    const out = newShiftsFor({
      weekStart: WEEK,
      closedDates: [],
      existing: [],
      copyFrom: { weekStart: LAST, shifts: [cena("2026-12-08", { roleTargets: [], positionsTotal: 3 })] },
    });
    expect(out.newShifts[0]).toMatchObject({ positionsTotal: 3, roleTargets: [] });
  });

  it("salta i giorni chiusi, i turni già presenti e quelli fuori dalla settimana di origine", () => {
    const out = newShiftsFor({
      weekStart: WEEK,
      closedDates: ["2026-12-15"],
      existing: [{ date: "2026-12-16", startTime: "18:00", endTime: "23:00", title: "Cena" }],
      copyFrom: { weekStart: LAST, shifts: [cena("2026-12-08"), cena("2026-12-09"), cena("2026-12-10"), cena("2026-12-14")] },
    });
    expect(out.newShifts.map((s) => s.date)).toEqual(["2026-12-17"]);
    expect(out.skipped.map((s) => [s.date, s.reason])).toEqual([
      ["2026-12-15", "La sede è chiusa quel giorno."],
      ["2026-12-16", "C'è già un turno uguale quel giorno."],
    ]);
  });

  it("modelli e copia insieme: chiavi uniche, niente doppioni fra le due", () => {
    const out = newShiftsFor({
      weekStart: WEEK,
      closedDates: [],
      existing: [],
      templates: { available: [pranzo], plan: [{ templateId: "t-pranzo", days: [2] }] },
      copyFrom: { weekStart: LAST, shifts: [cena("2026-12-08", { title: "Pranzo", startTime: "11:00", endTime: "15:00" }), cena("2026-12-09")] },
    });
    expect(out.newShifts.map((s) => [s.key, s.date, s.title])).toEqual([
      ["n1", "2026-12-15", "Pranzo"],
      ["n2", "2026-12-16", "Cena"],
    ]);
    expect(out.skipped).toHaveLength(1);
  });
});
