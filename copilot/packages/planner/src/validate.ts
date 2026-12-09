import { isBlocking, type RuleCode, type Violation } from "./rules.js";
import type { Assignment, PlanningPerson, PlanningShift, PlanningSnapshot } from "./snapshot.js";
import { dayStart, formatDuration, gapBetween, type Interval, minutesOf, overlaps } from "./time.js";

// Il validatore delle regole R1–R11 (docs/COPILOT.md §6). Funzione pura: stessi dati,
// stesso risultato. Lo usa il pianificatore a ogni scelta e l'approvazione sui dati
// freschi. I messaggi li legge il manager: niente tipo di assenza, niente nomi di
// altre sedi.

interface Span extends Interval {
  shiftId: string;
  /** Il giorno del turno (quello in cui comincia): conta per le ore del giorno. */
  date: string;
}

function spanOfShift(shift: PlanningShift): Span {
  return { shiftId: shift.id, date: shift.date, start: minutesOf(shift.startsAt), end: minutesOf(shift.endsAt) };
}

/** Tutti gli impegni della persona: quelli già nel calendario e quelli già proposti. */
function spansOf(snapshot: PlanningSnapshot, person: PlanningPerson, proposed: Assignment[]): Span[] {
  const spans: Span[] = snapshot.commitments
    .filter((c) => c.memberId === person.memberId)
    .map((c) => ({ shiftId: c.shiftId, date: c.startsAt.slice(0, 10), start: minutesOf(c.startsAt), end: minutesOf(c.endsAt) }));
  for (const a of proposed) {
    if (a.venueMemberId !== person.venueMemberId) continue;
    const shift = snapshot.shifts.find((s) => s.id === a.shiftId);
    if (shift) spans.push(spanOfShift(shift));
  }
  return spans;
}

function absenceInterval(a: { startDate: string; endDate: string; startTime: string | null; endTime: string | null }): Interval {
  if (a.startTime && a.endTime) {
    return { start: minutesOf(`${a.startDate}T${a.startTime}`), end: minutesOf(`${a.startDate}T${a.endTime}`) };
  }
  return { start: dayStart(a.startDate), end: dayStart(a.endDate) + 24 * 60 };
}

function sum(spans: Span[]): number {
  return spans.reduce((total, s) => total + (s.end - s.start), 0);
}

/**
 * Le regole violate se `candidate` si aggiunge alle assegnazioni già nel calendario
 * e a quelle già proposte (`proposed`, che non contiene `candidate`).
 */
export function validateAssignment(snapshot: PlanningSnapshot, proposed: Assignment[], candidate: Assignment): Violation[] {
  const out: Violation[] = [];
  const add = (rule: RuleCode, message: string) =>
    out.push({ rule, shiftId: candidate.shiftId, venueMemberId: candidate.venueMemberId, message });

  // R9: solo i turni da riempire (bozze aperte di questa sede e settimana).
  const shift = snapshot.shifts.find((s) => s.id === candidate.shiftId);
  if (!shift) {
    add("R9", "Il turno non è una bozza aperta di questa sede e settimana.");
    return out;
  }
  // R1: persona attiva nell'azienda e nella sede.
  const person = snapshot.people.find((p) => p.venueMemberId === candidate.venueMemberId);
  if (!person) {
    add("R1", "La persona non lavora più in questa sede.");
    return out;
  }
  const who = person.name;
  const span = spanOfShift(shift);

  // R2: il ruolo.
  if (shift.requirements.length > 0) {
    if (!candidate.roleId || !shift.requirements.some((r) => r.roleId === candidate.roleId)) {
      add("R2", `Il turno chiede ruoli precisi: serve indicare uno dei ruoli richiesti.`);
    } else if (!person.roleIds.includes(candidate.roleId)) {
      add("R2", `${who} non ha il ruolo richiesto.`);
    }
  } else if (candidate.roleId && !person.roleIds.includes(candidate.roleId)) {
    add("R2", `${who} non ha questo ruolo.`);
  }

  // R3 / R11: assenze. Mai il tipo: solo che c'è.
  for (const absence of snapshot.absences) {
    if (absence.memberId !== person.memberId || !overlaps(absenceInterval(absence), span)) continue;
    if (absence.status === "approved") add("R3", `${who} è assente in quella data.`);
    else add("R11", `${who} ha una richiesta di assenza in attesa per quella data.`);
  }

  // R4: sede chiusa o giorno di riposo.
  if (snapshot.closedDates.includes(shift.date)) add("R4", "La sede è chiusa quel giorno.");

  // R5 / R6: gli altri impegni della persona, in tutte le sedi.
  const others = spansOf(snapshot, person, proposed);
  const rules = snapshot.venue.rules;
  // Già nel turno: lo dice il turno stesso, anche se gli impegni non lo riportano.
  const alreadyIn = shift.assignments.some((x) => x.venueMemberId === person.venueMemberId);
  if (alreadyIn && !others.some((o) => o.shiftId === shift.id)) add("R5", `${who} è già in questo turno.`);
  for (const other of others) {
    if (other.shiftId === shift.id) {
      add("R5", `${who} è già in questo turno.`);
    } else if (overlaps(other, span)) {
      add("R5", `${who} ha già un turno che si sovrappone.`);
    } else if (rules.minRestMinutes > 0) {
      const gap = gapBetween(other, span);
      if (gap < rules.minRestMinutes) {
        add("R6", `Tra due turni di ${who} ci sarebbero solo ${formatDuration(gap)} di riposo (minimo ${formatDuration(rules.minRestMinutes)}).`);
      }
    }
  }

  // R7: ore massime al giorno e alla settimana (con questo turno).
  const day = others.filter((o) => o.date === shift.date && o.shiftId !== shift.id);
  const week = others.filter((o) => o.date >= snapshot.week.from && o.date <= snapshot.week.to && o.shiftId !== shift.id);
  const dayMinutes = sum(day) + (span.end - span.start);
  const weekMinutes = sum(week) + (span.end - span.start);
  if (rules.maxDailyMinutes > 0 && dayMinutes > rules.maxDailyMinutes) {
    add("R7", `${who} arriverebbe a ${formatDuration(dayMinutes)} quel giorno (massimo ${formatDuration(rules.maxDailyMinutes)}).`);
  }
  if (rules.maxWeeklyMinutes > 0 && weekMinutes > rules.maxWeeklyMinutes) {
    add("R7", `${who} arriverebbe a ${formatDuration(weekMinutes)} nella settimana (massimo ${formatDuration(rules.maxWeeklyMinutes)}).`);
  }

  // R8: posti per ruolo (o posti totali se il turno non chiede ruoli).
  const taken = [...shift.assignments, ...proposed.filter((a) => a.shiftId === shift.id)];
  if (shift.requirements.length > 0 && candidate.roleId) {
    const need = shift.requirements.find((r) => r.roleId === candidate.roleId);
    if (need && taken.filter((a) => a.roleId === candidate.roleId).length >= need.count) {
      add("R8", "I posti per questo ruolo sono già coperti.");
    }
  } else if (shift.requirements.length === 0 && taken.length >= shift.positionsTotal) {
    add("R8", "I posti del turno sono già coperti.");
  }

  // R10: ore da contratto (solo se chi chiede vede il contratto; il mese non si valuta su una settimana).
  const contract = person.contract;
  if (contract && contract.period !== "month") {
    const limit = contract.hours * 60;
    const worked = contract.period === "day" ? dayMinutes : weekMinutes;
    if (worked > limit) {
      add("R10", `${who} supererebbe le ore da contratto (${formatDuration(worked)} su ${formatDuration(limit)} ${contract.period === "day" ? "al giorno" : "a settimana"}).`);
    }
  }

  return out;
}

/** Una proposta intera, assegnazione per assegnazione, nell'ordine in cui è stata costruita. */
export function validateProposal(snapshot: PlanningSnapshot, assignments: Assignment[]): Violation[] {
  return assignments.flatMap((candidate, i) => validateAssignment(snapshot, assignments.slice(0, i), candidate));
}

export function blockingOnly(violations: Violation[]): Violation[] {
  return violations.filter((v) => isBlocking(v.rule));
}
