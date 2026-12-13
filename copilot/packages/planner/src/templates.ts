import type { PlanningShift } from "./snapshot.js";

// I turni che la bozza crea (M3b, M4). Due origini, stesso risultato:
// - dai modelli di turno, nei giorni che il manager ha detto in chat;
// - da un'altra settimana («come la scorsa»): stessa struttura (titoli, orari, posti per
//   ruolo), persone scelte da capo dal pianificatore con le regole di oggi.
// Qui diventano turni della settimana con una chiave al posto dell'id (nascono solo
// all'approvazione). Deterministico: niente date calcolate dal modello.

/** 1 = lunedì … 7 = domenica, come `isodow` di Postgres. */
export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface ShiftTemplate {
  id: string;
  name: string;
  /** "11:00" */
  startTime: string;
  endTime: string;
  breakMinutes: number;
  requireConfirmation: boolean;
  /** Solo ruoli attivi della sede: quelli archiviati li toglie chi legge i modelli. */
  roleTargets: { roleId: string; count: number }[];
}

export interface TemplateDays {
  templateId: string;
  days: Weekday[];
}

/** Un turno di un'altra settimana da ripetere. */
export interface SourceShift {
  date: string;
  title: string;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  requireConfirmation: boolean;
  /** Solo ruoli attivi della sede. */
  roleTargets: { roleId: string; count: number }[];
  /** I posti, quando il turno non chiede ruoli. */
  positionsTotal: number;
}

/** Un turno che la bozza creerà, come lo salva `ai_proposals.payload.newShifts`. */
export interface NewShift {
  key: string;
  /** Il modello da cui nasce; null se è la copia di un turno di un'altra settimana. */
  templateId: string | null;
  date: string;
  title: string;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  requireConfirmation: boolean;
  roleTargets: { roleId: string; count: number }[];
  /** Come private.positions_for: la somma dei posti per ruolo; senza ruoli, i posti del turno. */
  positionsTotal: number;
}

/** Un turno della settimana che c'è già, in bozza o pubblicato. */
export interface ExistingShift {
  date: string;
  startTime: string;
  endTime: string;
  title: string;
}

export interface SkippedDay {
  /** Il nome del modello o del turno. */
  templateName: string;
  date: string;
  reason: string;
}

export interface ExpandedTemplates {
  newShifts: NewShift[];
  /** Gli stessi turni nella forma che legge il pianificatore (id = chiave). */
  planningShifts: PlanningShift[];
  /** Giorni saltati, con il perché: il Copilot li dice al manager. */
  skipped: SkippedDay[];
}

export interface NewShiftsInput {
  /** Il lunedì della settimana da preparare, "AAAA-MM-GG". */
  weekStart: string;
  closedDates: readonly string[];
  existing: readonly ExistingShift[];
  templates?: { available: ShiftTemplate[]; plan: TemplateDays[] };
  /** «Come la settimana del …»: il suo lunedì e i suoi turni. */
  copyFrom?: { weekStart: string; shifts: SourceShift[] };
}

export interface ExpandInput {
  weekStart: string;
  templates: ShiftTemplate[];
  plan: TemplateDays[];
  closedDates: readonly string[];
  existing: readonly ExistingShift[];
}

export class UnknownTemplateError extends Error {
  constructor(readonly templateId: string) {
    super(`Modello sconosciuto: ${templateId}`);
    this.name = "UnknownTemplateError";
  }
}

const DAY_MS = 86_400_000;
const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

/** Inizio e fine nell'ora locale della sede; se finisce prima di iniziare, finisce il giorno dopo. */
function instants(date: string, startTime: string, endTime: string) {
  const endDate = endTime <= startTime ? addDays(date, 1) : date;
  return { startsAt: `${date}T${startTime}:00`, endsAt: `${endDate}T${endTime}:00` };
}

const sameShift = (a: ExistingShift, b: ExistingShift) =>
  a.date === b.date &&
  a.startTime === b.startTime &&
  a.endTime === b.endTime &&
  a.title.trim().toLowerCase() === b.title.trim().toLowerCase();

type Candidate = Omit<NewShift, "key">;

function fromTemplates(weekStart: string, available: ShiftTemplate[], plan: TemplateDays[]): Candidate[] {
  const byId = new Map(available.map((t) => [t.id, t]));
  const out: Candidate[] = [];
  for (const item of plan) {
    const template = byId.get(item.templateId);
    if (!template) throw new UnknownTemplateError(item.templateId);
    // Giorni in ordine e senza doppioni: «lun, lun, mer» è lunedì e mercoledì.
    for (const day of [...new Set(item.days)].sort((a, b) => a - b)) {
      const roleTargets = template.roleTargets.filter((r) => r.count > 0);
      out.push({
        templateId: template.id,
        date: addDays(weekStart, day - 1),
        title: template.name,
        startTime: template.startTime,
        endTime: template.endTime,
        breakMinutes: template.breakMinutes,
        requireConfirmation: template.requireConfirmation,
        roleTargets,
        positionsTotal: Math.max(1, roleTargets.reduce((n, r) => n + r.count, 0)),
      });
    }
  }
  return out;
}

function fromWeek(weekStart: string, source: NonNullable<NewShiftsInput["copyFrom"]>): Candidate[] {
  const shift = daysBetween(source.weekStart, weekStart);
  return source.shifts
    .filter((s) => s.date >= source.weekStart && s.date <= addDays(source.weekStart, 6))
    .sort((a, b) => `${a.date} ${a.startTime} ${a.title}`.localeCompare(`${b.date} ${b.startTime} ${b.title}`))
    .map((s) => {
      const roleTargets = s.roleTargets.filter((r) => r.count > 0);
      return {
        templateId: null,
        date: addDays(s.date, shift), // stesso giorno della settimana
        title: s.title,
        startTime: s.startTime,
        endTime: s.endTime,
        breakMinutes: s.breakMinutes,
        requireConfirmation: s.requireConfirmation,
        roleTargets,
        positionsTotal: roleTargets.length > 0 ? roleTargets.reduce((n, r) => n + r.count, 0) : Math.max(1, s.positionsTotal),
      };
    });
}

/** I turni nuovi della settimana: dai modelli e/o da un'altra settimana, senza giorni chiusi né doppioni. */
export function newShiftsFor({ weekStart, closedDates, existing, templates, copyFrom }: NewShiftsInput): ExpandedTemplates {
  const candidates = [
    ...(templates ? fromTemplates(weekStart, templates.available, templates.plan) : []),
    ...(copyFrom ? fromWeek(weekStart, copyFrom) : []),
  ];
  const closed = new Set(closedDates);
  const taken: ExistingShift[] = [...existing];
  const newShifts: NewShift[] = [];
  const skipped: SkippedDay[] = [];

  for (const c of candidates) {
    if (closed.has(c.date)) {
      skipped.push({ templateName: c.title, date: c.date, reason: "La sede è chiusa quel giorno." });
      continue;
    }
    if (taken.some((s) => sameShift(s, c))) {
      skipped.push({ templateName: c.title, date: c.date, reason: "C'è già un turno uguale quel giorno." });
      continue;
    }
    taken.push(c);
    newShifts.push({ key: `n${newShifts.length + 1}`, ...c });
  }

  const planningShifts = newShifts.map(planningShiftOf);

  return { newShifts, planningShifts, skipped };
}

/** Un turno nuovo della bozza come turno da pianificare: l'id è la sua chiave (n1, n2…). */
export function planningShiftOf(s: NewShift): PlanningShift {
  return {
    id: s.key,
    title: s.title,
    date: s.date,
    ...instants(s.date, s.startTime, s.endTime),
    positionsTotal: s.positionsTotal,
    requirements: s.roleTargets.map((r) => ({ roleId: r.roleId, count: r.count })),
    assignments: [],
  };
}

/** Solo dai modelli (M3b). */
export function expandTemplates({ weekStart, templates, plan, closedDates, existing }: ExpandInput): ExpandedTemplates {
  return newShiftsFor({ weekStart, closedDates, existing, templates: { available: templates, plan } });
}
