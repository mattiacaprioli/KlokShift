import { describe, expect, it } from "vitest";
import { CopilotApiError } from "../../web/src/copilot/api";
import type { ProposalAssignment } from "../../web/src/copilot/contracts";
import {
  allIndexes,
  conflictsByIndex,
  buildGrid,
  dayLabel,
  mondayOf,
  planningLink,
  uncoveredReasons,
  weekOptions,
  proposalErrorMessage,
  shiftLabel,
  weekLabel,
  weekStarted,
} from "../../web/src/copilot/proposals";

const cena = { date: "2026-12-15", startTime: "18:00", endTime: "23:00", title: "Cena" };
const pranzo = { date: "2026-12-15", startTime: "11:00", endTime: "15:00", title: "Pranzo" };

function row(index: number, shiftId: string, venueMemberId: string, shift = cena): ProposalAssignment {
  return { index, shiftId, shift, venueMemberId, person: venueMemberId, roleId: null, role: null, reason: "", warnings: [], applied: null, newShift: false };
}

describe("bozze dei turni", () => {
  it("la settimana si legge come un intervallo, anche a cavallo dei mesi", () => {
    expect(weekLabel("2026-12-14")).toBe("14 – 20 dicembre 2026");
    expect(weekLabel("2026-12-28")).toBe("28 dicembre – 3 gennaio 2027");
  });

  it("il turno ha giorno, orario e nome; uno cancellato lo dice", () => {
    expect(shiftLabel(cena)).toBe("mar 15 dic · 18:00–23:00 · Cena");
    expect(shiftLabel(null)).toBe("Turno non più disponibile");
  });

  it("la griglia: persone in riga per nome, giorni in colonna, scoperti in cima, turni spariti a parte", () => {
    const grid = buildGrid({
      weekStart: "2026-12-14",
      assignments: [
        row(0, "s-cena", "luca"),
        row(1, "s-pranzo", "luca", pranzo),
        row(2, "s-via", "anna", null as never),
        { ...row(3, "s-cena", "emma"), person: "Emma", warnings: [{ rule: "R6", message: "Riposo breve" }] },
      ],
      uncovered: [{ shiftId: "s-cena", shift: cena, newShift: false, roleId: "r", role: "Barman", missing: 1, reason: "" }],
    });
    expect(grid.dates).toEqual(["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"]);
    expect(grid.rows.map((r) => r.person)).toEqual(["Emma", "luca"]);
    // Martedì di Luca: prima il pranzo, poi la cena.
    expect(grid.rows[1]!.days[1]!.map((a) => a.index)).toEqual([1, 0]);
    expect(grid.rows[0]!.warnings).toBe(1);
    expect(grid.uncovered[1]).toHaveLength(1);
    expect(grid.orphans.map((a) => a.index)).toEqual([2]);
    expect(dayLabel("2026-12-15")).toBe("mar 15");
  });

  it("i conflitti finiscono sulla riga giusta, solo fra quelle che si approvavano", () => {
    const rows = [row(0, "s-1", "emma"), row(1, "s-1", "luca"), row(2, "s-2", "emma")];
    const conflicts = [
      { rule: "R3", message: "Emma è assente.", shiftId: "s-2", venueMemberId: "emma" },
      { rule: "R7", message: "Emma supera le ore.", shiftId: "s-2", venueMemberId: "emma" },
      { rule: "R5", message: "Luca è già nel turno.", shiftId: "s-1", venueMemberId: "luca" },
    ];
    const byIndex = conflictsByIndex(rows, conflicts, new Set([0, 2]));
    expect([...byIndex]).toEqual([[2, ["Emma è assente.", "Emma supera le ore."]]]);
  });

  it("si parte con tutte le righe selezionate", () => {
    expect([...allIndexes({ assignments: [row(0, "s", "a"), row(1, "s", "b")] })]).toEqual([0, 1]);
  });

  it("ogni rifiuto del server ha la sua frase", () => {
    expect(proposalErrorMessage(new CopilotApiError("proposal_expired"))).toContain("scaduta");
    expect(proposalErrorMessage(new CopilotApiError("proposal_not_pending"))).toContain("già stata decisa");
    expect(proposalErrorMessage(new Error("boh"))).toContain("Riprova");
  });

  it("con la riga nel conflitto (turni nuovi) non serve confrontare turno e persona", () => {
    const rows = [row(0, "new:n1", "emma"), row(1, "new:n2", "emma")];
    const byIndex = conflictsByIndex(rows, [{ rule: "R4", message: "Sede chiusa.", shiftId: "n2", venueMemberId: "emma", index: 1 }], new Set([0, 1]));
    expect([...byIndex]).toEqual([[1, ["Sede chiusa."]]]);
  });

  it("il filtro delle settimane: dal lunedì, prossime e passate, con «questa» e «prossima»", () => {
    const today = new Date("2026-12-09T13:00:00Z"); // mercoledì
    expect(mondayOf(today)).toBe("2026-12-07");
    expect(mondayOf(new Date("2026-12-13T23:30:00Z"))).toBe("2026-12-14"); // a Roma è già lunedì 14, 00:30
    const options = weekOptions(today, 1, 1);
    expect(options).toEqual([
      { value: "2026-12-14", label: "14 – 20 dicembre 2026 (prossima)" },
      { value: "2026-12-07", label: "7 – 13 dicembre 2026 (questa)" },
      { value: "2026-11-30", label: "30 novembre – 6 dicembre 2026" },
    ]);
  });
});

describe("bozza senza persone", () => {
  const u = (role: string | null, reason: string) =>
    ({ shiftId: "s", shift: null, newShift: false, roleId: null, role, missing: 1, reason });

  it("un motivo per riga, con i ruoli, senza ripetizioni", () => {
    const reasons = uncoveredReasons({
      uncovered: [
        u("Barman", "Nessuno nel team della sede ha questo ruolo."),
        u("Barman", "Nessuno nel team della sede ha questo ruolo."),
        u("Cuoco", "Nessuno nel team della sede ha questo ruolo."),
        u(null, "Tutti hanno già un turno in quell'orario."),
      ],
    });
    expect(reasons).toEqual([
      "Barman, Cuoco: nessuno nel team della sede ha questo ruolo.",
      "Tutti hanno già un turno in quell'orario.",
    ]);
  });

  it("porta alla settimana e alla sede della bozza in Turni", () => {
    expect(planningLink({ weekStart: "2026-12-14", venueId: "v-1" })).toBe("/planning?giorno=2026-12-14&sede=v-1");
  });
});

describe("weekStarted", () => {
  it("la settimana della bozza è iniziata da lunedì a mezzanotte, ora di Roma", () => {
    expect(weekStarted({ weekStart: "2026-12-21" }, new Date("2026-12-20T22:59:00Z"))).toBe(false); // domenica 23:59 a Roma
    expect(weekStarted({ weekStart: "2026-12-21" }, new Date("2026-12-20T23:00:00Z"))).toBe(true); // lunedì 00:00 a Roma
    expect(weekStarted({ weekStart: "2026-12-28" }, new Date("2026-12-23T10:00:00Z"))).toBe(false);
  });
});
