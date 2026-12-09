import { CopilotApiError } from "./api";
import type { ProposalAssignment, ProposalConflict, ProposalShift, ProposalStatus, ProposalView } from "./contracts";

// La logica della schermata delle bozze, senza React: raggruppare per turno,
// scrivere date e stati, appoggiare i conflitti sulla riga giusta.
// Provata in tests/unit/copilotProposals.

const DAY = new Intl.DateTimeFormat("it-IT", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const DAY_MONTH = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "long", timeZone: "UTC" });
const DAY_MONTH_YEAR = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

const utc = (date: string) => new Date(`${date}T00:00:00Z`);

function addDays(date: string, days: number): string {
  const d = utc(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** "14 – 20 dicembre 2026"; a cavallo di due mesi "28 dicembre – 3 gennaio 2027". */
export function weekLabel(weekStart: string): string {
  const end = addDays(weekStart, 6);
  const sameMonth = weekStart.slice(0, 7) === end.slice(0, 7);
  const from = sameMonth ? String(utc(weekStart).getUTCDate()) : DAY_MONTH.format(utc(weekStart));
  return `${from} – ${DAY_MONTH_YEAR.format(utc(end))}`;
}

/** "mar 15 dic · 18:00–23:00 · Cena" */
export function shiftLabel(shift: ProposalShift | null): string {
  if (!shift) return "Turno non più disponibile";
  return `${DAY.format(utc(shift.date)).replace(/\./g, "")} · ${shift.startTime}–${shift.endTime} · ${shift.title}`;
}

export const STATUS_LABEL: Record<ProposalStatus, string> = {
  pending: "Da decidere",
  approved: "Approvata",
  partially_approved: "Approvata in parte",
  rejected: "Rifiutata",
  superseded: "Sostituita da una più recente",
  expired: "Scaduta",
};

export const STATUS_TONE: Record<ProposalStatus, "gold" | "success" | "neutral" | "error"> = {
  pending: "gold",
  approved: "success",
  partially_approved: "success",
  rejected: "neutral",
  superseded: "neutral",
  expired: "neutral",
};

export type ShiftGroup = {
  shiftId: string;
  shift: ProposalShift | null;
  /** Il turno nasce con la bozza, da un modello. */
  newShift: boolean;
  assignments: ProposalAssignment[];
};

/** Le assegnazioni raccolte per turno, in ordine di giorno e orario; i turni spariti in fondo. */
export function groupByShift(assignments: ProposalAssignment[]): ShiftGroup[] {
  const groups = new Map<string, ShiftGroup>();
  for (const a of assignments) {
    const group = groups.get(a.shiftId) ?? { shiftId: a.shiftId, shift: a.shift, newShift: a.newShift, assignments: [] };
    group.assignments.push(a);
    groups.set(a.shiftId, group);
  }
  // Confronto per codice, non localeCompare: "~" deve stare dopo le date.
  const key = (g: ShiftGroup) => (g.shift ? `${g.shift.date} ${g.shift.startTime}` : "~");
  return [...groups.values()].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
}

/**
 * Il server dice turno e persona; la schermata ragiona per riga. Solo fra le
 * righe che si stavano approvando: la stessa persona sullo stesso turno è una riga sola.
 */
export function conflictsByIndex(
  assignments: ProposalAssignment[],
  conflicts: ProposalConflict[],
  selected: ReadonlySet<number>,
): Map<number, string[]> {
  const out = new Map<number, string[]>();
  for (const c of conflicts) {
    // Dalla M3b il server dice la riga; prima, turno e persona.
    const row =
      c.index !== undefined
        ? assignments.find((a) => a.index === c.index)
        : assignments.find((a) => selected.has(a.index) && a.shiftId === c.shiftId && a.venueMemberId === c.venueMemberId);
    if (!row) continue;
    out.set(row.index, [...(out.get(row.index) ?? []), c.message]);
  }
  return out;
}

/** Tutte le righe, già selezionate: si parte da "approvo tutto" e si toglie. */
export function allIndexes(view: Pick<ProposalView, "assignments">): Set<number> {
  return new Set(view.assignments.map((a) => a.index));
}

/** Cosa legge il manager quando una decisione non va a buon fine. */
export function proposalErrorMessage(error: unknown): string {
  if (error instanceof CopilotApiError) {
    switch (error.code) {
      case "proposal_conflicts":
        return "Alcune assegnazioni non rispettano più le regole: le trovi segnate qui sotto. Non è stato salvato niente.";
      case "proposal_not_pending":
        return "La bozza è già stata decisa, anche da un altro manager.";
      case "proposal_expired":
        return "La settimana è già iniziata: la bozza è scaduta. Chiedi al Copilot una bozza nuova.";
      case "proposal_invalid":
        return "La selezione non è valida: ricarica la pagina e riprova.";
      case "not_allowed":
        return "Non puoi decidere i turni di questa sede.";
      case "workspace_read_only":
        return "L'azienda è in sola lettura: i turni non si possono cambiare.";
      case "not_found":
        return "Questa bozza non c'è più.";
      case "unauthorized":
        return "La sessione è scaduta: esci e accedi di nuovo.";
      default:
        break;
    }
  }
  return "Il Copilot non risponde in questo momento. Riprova tra poco.";
}
