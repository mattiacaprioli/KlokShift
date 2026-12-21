import { CopilotApiError } from "./api";
import type {
  ProposalAssignment,
  ProposalConflict,
  ProposalShift,
  ProposalStatus,
  ProposalUncovered,
  ProposalView,
} from "./contracts";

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

/** «18:00–23:00» */
export const timeRange = (shift: ProposalShift) => `${shift.startTime}–${shift.endTime}`;

/** «lun 21» per l'intestazione della griglia. */
export function dayLabel(date: string): string {
  return new Intl.DateTimeFormat("it-IT", { weekday: "short", day: "numeric", timeZone: "UTC" })
    .format(utc(date))
    .replace(/\./g, "");
}

export type GridRow = {
  venueMemberId: string;
  person: string;
  /** Le assegnazioni di ogni giorno (7 colonne), in ordine di orario. */
  days: ProposalAssignment[][];
  /** Quante righe di questa persona hanno avvisi: serve al filtro. */
  warnings: number;
};

export type ProposalGrid = {
  /** I 7 giorni, da lunedì. */
  dates: string[];
  /** «Da coprire»: i posti scoperti di ogni giorno. */
  uncovered: ProposalUncovered[][];
  rows: GridRow[];
  /** Turni spariti nel frattempo: non hanno un giorno, vanno elencati a parte. */
  orphans: ProposalAssignment[];
};

const byTime = (a: { shift: ProposalShift | null }, b: { shift: ProposalShift | null }) =>
  (a.shift?.startTime ?? "").localeCompare(b.shift?.startTime ?? "");

/**
 * La bozza come la griglia di Turni: persone in riga, giorni in colonna, i posti scoperti
 * in cima. Con 30 persone la pagina resta alta 30 righe, non 60 schede.
 */
export function buildGrid(view: Pick<ProposalView, "weekStart" | "assignments" | "uncovered">): ProposalGrid {
  const dates = Array.from({ length: 7 }, (_, i) => addDays(view.weekStart, i));
  const column = (date: string | undefined) => (date ? dates.indexOf(date) : -1);
  const empty = <T,>() => dates.map(() => [] as T[]);

  const rows = new Map<string, GridRow>();
  const orphans: ProposalAssignment[] = [];
  for (const a of view.assignments) {
    const col = column(a.shift?.date);
    if (col < 0) {
      orphans.push(a);
      continue;
    }
    const row = rows.get(a.venueMemberId) ?? {
      venueMemberId: a.venueMemberId,
      person: a.person ?? "Persona non più in sede",
      days: empty<ProposalAssignment>(),
      warnings: 0,
    };
    row.days[col]!.push(a);
    if (a.warnings.length > 0) row.warnings += 1;
    rows.set(a.venueMemberId, row);
  }

  const uncovered = empty<ProposalUncovered>();
  for (const u of view.uncovered) {
    const col = column(u.shift?.date);
    if (col >= 0) uncovered[col]!.push(u);
  }

  for (const row of rows.values()) row.days.forEach((d) => d.sort(byTime));
  uncovered.forEach((d) => d.sort(byTime));

  return {
    dates,
    uncovered,
    rows: [...rows.values()].sort((a, b) => a.person.localeCompare(b.person, "it")),
    orphans,
  };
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
        return "I turni scelti sono già tutti finiti: la bozza è scaduta e i turni non sono cambiati.";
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

/** La settimana della bozza è già iniziata (fuso di Roma): approvando, i turni già finiti si saltano. */
export function weekStarted(view: Pick<ProposalView, "weekStart">, now: Date = new Date()): boolean {
  return mondayOf(now) >= view.weekStart;
}

/** La settimana della bozza in Turni, sulla sua sede: lì si modificano orari, note e persone. */
export function planningLink(view: Pick<ProposalView, "weekStart" | "venueId">): string {
  return `/planning?giorno=${view.weekStart}&sede=${view.venueId}`;
}

/** Perché restano posti scoperti, una riga per motivo (con i ruoli), senza ripetizioni. */
export function uncoveredReasons(view: Pick<ProposalView, "uncovered">): string[] {
  const byReason = new Map<string, Set<string>>();
  for (const u of view.uncovered) {
    const roles = byReason.get(u.reason) ?? new Set<string>();
    if (u.role) roles.add(u.role);
    byReason.set(u.reason, roles);
  }
  return [...byReason].map(([reason, roles]) => (roles.size > 0 ? `${[...roles].join(", ")}: ${lowerFirst(reason)}` : reason));
}

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

/** Il lunedì della settimana di `date`, "AAAA-MM-GG" (fuso di Roma). */
export function mondayOf(date: Date): string {
  const iso = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(date);
  const dow = utc(iso).getUTCDay() || 7; // lunedì = 1 … domenica = 7
  return addDays(iso, 1 - dow);
}

/**
 * Le settimane del filtro, dalla più lontana nel futuro: le prossime `ahead` e le ultime
 * `back` (le bozze decise restano 12 mesi, ma si cercano quasi sempre quelle recenti).
 */
export function weekOptions(today: Date = new Date(), ahead = 4, back = 12): { value: string; label: string }[] {
  const monday = mondayOf(today);
  const out: { value: string; label: string }[] = [];
  for (let i = ahead; i >= -back; i--) {
    const value = addDays(monday, i * 7);
    const when = i === 0 ? " (questa)" : i === 1 ? " (prossima)" : "";
    out.push({ value, label: `${weekLabel(value)}${when}` });
  }
  return out;
}
