import type { PlanningShift } from "./snapshot.js";

// Dai modelli ai turni (M3b, US-13). Il manager dice in chat quali modelli e in quali
// giorni; qui diventano turni della settimana, con una chiave al posto dell'id (nasceranno
// solo all'approvazione). Il pianificatore li riempie come gli altri turni in bozza.
// Deterministico: niente date calcolate dal modello.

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

/** Un turno che la bozza creerà, come lo salva `ai_proposals.payload.newShifts`. */
export interface NewShift {
  key: string;
  templateId: string;
  date: string;
  title: string;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  requireConfirmation: boolean;
  roleTargets: { roleId: string; count: number }[];
}

/** Un turno della settimana che c'è già, in bozza o pubblicato. */
export interface ExistingShift {
  date: string;
  startTime: string;
  endTime: string;
  title: string;
}

export interface SkippedDay {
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

export interface ExpandInput {
  /** Il lunedì, "AAAA-MM-GG". */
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

function dateOf(weekStart: string, day: Weekday): string {
  const d = new Date(`${weekStart}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + day - 1);
  return d.toISOString().slice(0, 10);
}

function nextDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Inizio e fine nell'ora locale della sede; se finisce prima di iniziare, finisce il giorno dopo. */
function instants(date: string, startTime: string, endTime: string) {
  const endDate = endTime <= startTime ? nextDay(date) : date;
  return { startsAt: `${date}T${startTime}:00`, endsAt: `${endDate}T${endTime}:00` };
}

const sameShift = (a: ExistingShift, b: ExistingShift) =>
  a.date === b.date &&
  a.startTime === b.startTime &&
  a.endTime === b.endTime &&
  a.title.trim().toLowerCase() === b.title.trim().toLowerCase();

export function expandTemplates({ weekStart, templates, plan, closedDates, existing }: ExpandInput): ExpandedTemplates {
  const byId = new Map(templates.map((t) => [t.id, t]));
  const closed = new Set(closedDates);
  const newShifts: NewShift[] = [];
  const skipped: SkippedDay[] = [];
  const taken: ExistingShift[] = [...existing];

  for (const item of plan) {
    const template = byId.get(item.templateId);
    if (!template) throw new UnknownTemplateError(item.templateId);

    // Giorni in ordine e senza doppioni: «lun, lun, mer» è lunedì e mercoledì.
    for (const day of [...new Set(item.days)].sort((a, b) => a - b)) {
      const date = dateOf(weekStart, day);
      const candidate = { date, startTime: template.startTime, endTime: template.endTime, title: template.name };
      if (closed.has(date)) {
        skipped.push({ templateName: template.name, date, reason: "La sede è chiusa quel giorno." });
        continue;
      }
      if (taken.some((s) => sameShift(s, candidate))) {
        skipped.push({ templateName: template.name, date, reason: "C'è già un turno uguale quel giorno." });
        continue;
      }
      taken.push(candidate);
      newShifts.push({
        key: `n${newShifts.length + 1}`,
        templateId: template.id,
        date,
        title: template.name,
        startTime: template.startTime,
        endTime: template.endTime,
        breakMinutes: template.breakMinutes,
        requireConfirmation: template.requireConfirmation,
        roleTargets: template.roleTargets.filter((r) => r.count > 0),
      });
    }
  }

  const planningShifts: PlanningShift[] = newShifts.map((s) => ({
    id: s.key,
    title: s.title,
    date: s.date,
    ...instants(s.date, s.startTime, s.endTime),
    // Come private.positions_for: la somma dei posti per ruolo, almeno 1.
    positionsTotal: Math.max(1, s.roleTargets.reduce((n, r) => n + r.count, 0)),
    requirements: s.roleTargets.map((r) => ({ roleId: r.roleId, count: r.count })),
    assignments: [],
  }));

  return { newShifts, planningShifts, skipped };
}
