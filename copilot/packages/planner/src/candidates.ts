import { blockingOnly, validateAssignment } from "./validate.js";
import type { Violation } from "./rules.js";
import type { Assignment, PlanningPerson, PlanningShift, PlanningSnapshot } from "./snapshot.js";
import { minutesOf } from "./time.js";

// Chi può prendere un posto, e in che ordine: lo usano il pianificatore (planWeek) e la
// ricerca di un sostituto (findReplacements). Stesso ordine nelle due strade.

/** Minuti della persona nella settimana: calendario (tutte le sedi) + bozza in costruzione. */
export function weekMinutes(snapshot: PlanningSnapshot, person: PlanningPerson, proposed: Assignment[]): number {
  const inWeek = (startsAt: string) => startsAt.slice(0, 10) >= snapshot.week.from && startsAt.slice(0, 10) <= snapshot.week.to;
  let total = 0;
  for (const c of snapshot.commitments) {
    if (c.memberId === person.memberId && inWeek(c.startsAt)) total += minutesOf(c.endsAt) - minutesOf(c.startsAt);
  }
  for (const a of proposed) {
    if (a.venueMemberId !== person.venueMemberId) continue;
    const s = snapshot.shifts.find((x) => x.id === a.shiftId);
    if (s) total += minutesOf(s.endsAt) - minutesOf(s.startsAt);
  }
  return total;
}

/** Ore da contratto della settimana in minuti (il mese si divide su ~4,33 settimane), o null. */
export function weeklyContractMinutes(person: PlanningPerson): number | null {
  const c = person.contract;
  if (!c) return null;
  if (c.period === "week") return c.hours * 60;
  if (c.period === "day") return c.hours * 60 * 5;
  return Math.round((c.hours * 60 * 12) / 52);
}

export interface Candidate {
  person: PlanningPerson;
  warnings: Violation[];
  minutes: number;
  /** Minuti che mancano alle ore da contratto (più alto = più indicato); 0 senza contratto. */
  room: number;
}

/** Un posto da prendere: un turno e il ruolo (null se il turno non chiede ruoli). */
export interface CandidateSlot {
  shift: PlanningShift;
  roleId: string | null;
}

/** Chi passa le regole bloccanti per il posto, in ordine; e chi no, con le regole violate. */
export function candidatesFor(
  snapshot: PlanningSnapshot,
  proposed: Assignment[],
  slot: CandidateSlot,
): { ok: Candidate[]; blocked: { person: PlanningPerson; violations: Violation[] }[] } {
  const ok: Candidate[] = [];
  const blocked: { person: PlanningPerson; violations: Violation[] }[] = [];
  for (const person of snapshot.people) {
    const candidate: Assignment = { shiftId: slot.shift.id, venueMemberId: person.venueMemberId, roleId: slot.roleId };
    const violations = validateAssignment(snapshot, proposed, candidate);
    const blocking = blockingOnly(violations);
    if (blocking.length > 0) {
      blocked.push({ person, violations: blocking });
      continue;
    }
    const minutes = weekMinutes(snapshot, person, proposed);
    const contract = weeklyContractMinutes(person);
    ok.push({ person, warnings: violations, minutes, room: contract === null ? 0 : contract - minutes });
  }
  // Prima chi non ha avvisi, poi chi è più lontano dal contratto, poi chi ha meno ore, poi il nome.
  ok.sort(
    (a, b) =>
      Number(a.warnings.length > 0) - Number(b.warnings.length > 0) ||
      b.room - a.room ||
      a.minutes - b.minutes ||
      a.person.name.localeCompare(b.person.name, "it") ||
      a.person.venueMemberId.localeCompare(b.person.venueMemberId),
  );
  return { ok, blocked };
}
