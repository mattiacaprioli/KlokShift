import { blockingOnly, validateAssignment } from "./validate.js";
import type { Violation } from "./rules.js";
import type { Assignment, PlanningPerson, PlanningShift, PlanningSnapshot } from "./snapshot.js";
import { formatDuration, minutesOf } from "./time.js";

// Il pianificatore (ADR-0004): euristica deterministica, nessun modello, nessun caso.
// 1. Tra i posti scoperti sceglie il più difficile: quello con meno persone possibili
//    (così chi può coprire solo quel posto non viene "speso" altrove).
// 2. Ci mette la persona migliore: senza avvisi, più lontana dalle ore da contratto,
//    con meno ore nella settimana (equità), poi in ordine di nome.
// 3. Ogni scelta passa dal validatore: una bozza non viola mai R1–R9.
// Il modello non assegna mai: interpreta la richiesta e spiega i motivi scritti qui.

export interface PlannedAssignment extends Assignment {
  /** Perché questa persona, in parole per il manager. */
  reason: string;
  /** Avvisi (R10, R11): la scelta è ammessa, ma il manager li vede. */
  warnings: Violation[];
}

export interface UncoveredSlot {
  shiftId: string;
  roleId: string | null;
  missing: number;
  reason: string;
}

export interface Plan {
  assignments: PlannedAssignment[];
  uncovered: UncoveredSlot[];
}

export interface PlanOptions {
  /** Nomi dei ruoli per i motivi («ha il ruolo Sala»); senza, si dice «ha il ruolo richiesto». */
  roleNames?: Record<string, string>;
}

interface Slot {
  shift: PlanningShift;
  roleId: string | null;
  missing: number;
}

/** I posti scoperti: per ruolo, o per posti totali se il turno non chiede ruoli. */
function openSlots(snapshot: PlanningSnapshot): Slot[] {
  const slots: Slot[] = [];
  for (const shift of snapshot.shifts) {
    if (shift.requirements.length > 0) {
      for (const r of shift.requirements) {
        const taken = shift.assignments.filter((a) => a.roleId === r.roleId).length;
        if (r.count > taken) slots.push({ shift, roleId: r.roleId, missing: r.count - taken });
      }
    } else if (shift.positionsTotal > shift.assignments.length) {
      slots.push({ shift, roleId: null, missing: shift.positionsTotal - shift.assignments.length });
    }
  }
  return slots;
}

/** Minuti della persona nella settimana: calendario (tutte le sedi) + bozza in costruzione. */
function weekMinutes(snapshot: PlanningSnapshot, person: PlanningPerson, proposed: Assignment[]): number {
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
function weeklyContractMinutes(person: PlanningPerson): number | null {
  const c = person.contract;
  if (!c) return null;
  if (c.period === "week") return c.hours * 60;
  if (c.period === "day") return c.hours * 60 * 5;
  return Math.round((c.hours * 60 * 12) / 52);
}

interface Candidate {
  person: PlanningPerson;
  warnings: Violation[];
  minutes: number;
  /** Minuti che mancano alle ore da contratto (più alto = più indicato); 0 senza contratto. */
  room: number;
}

function candidatesFor(snapshot: PlanningSnapshot, proposed: Assignment[], slot: Slot): { ok: Candidate[]; blocked: Violation[] } {
  const ok: Candidate[] = [];
  const blocked: Violation[] = [];
  for (const person of snapshot.people) {
    const candidate: Assignment = { shiftId: slot.shift.id, venueMemberId: person.venueMemberId, roleId: slot.roleId };
    const violations = validateAssignment(snapshot, proposed, candidate);
    const blocking = blockingOnly(violations);
    if (blocking.length > 0) {
      blocked.push(...blocking);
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

function reasonFor(c: Candidate, slot: Slot, options: PlanOptions): string {
  const role = slot.roleId ? (options.roleNames?.[slot.roleId] ? `il ruolo ${options.roleNames[slot.roleId]}` : "il ruolo richiesto") : null;
  const parts = [role ? `ha ${role}` : null, "non ha altri impegni in quell'orario"].filter(Boolean);
  const contract = weeklyContractMinutes(c.person);
  const hours =
    contract === null
      ? `ha ${formatDuration(c.minutes)} questa settimana`
      : `ha ${formatDuration(c.minutes)} su ${formatDuration(contract)} di contratto questa settimana`;
  return `${c.person.name}: ${parts.join(", ")} e ${hours}.`;
}

/** Perché un posto resta scoperto: la regola che ha escluso più persone. */
function uncoveredReason(blocked: Violation[], slot: Slot, snapshot: PlanningSnapshot): string {
  if (slot.roleId && !snapshot.people.some((p) => p.roleIds.includes(slot.roleId!))) {
    return "Nessuno nel team della sede ha questo ruolo.";
  }
  const counts = new Map<string, number>();
  for (const v of blocked) counts.set(v.rule, (counts.get(v.rule) ?? 0) + 1);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];
  switch (top) {
    case "R3":
      return "Chi potrebbe coprirlo è assente.";
    case "R4":
      return "La sede è chiusa quel giorno.";
    case "R5":
      return "Chi potrebbe coprirlo ha già un turno sovrapposto.";
    case "R6":
      return "Chi potrebbe coprirlo non avrebbe il riposo minimo.";
    case "R7":
      return "Chi potrebbe coprirlo supererebbe le ore massime.";
    default:
      return "Nessuno può coprirlo rispettando le regole della sede.";
  }
}

export function planWeek(snapshot: PlanningSnapshot, options: PlanOptions = {}): Plan {
  const assignments: PlannedAssignment[] = [];
  const remaining = openSlots(snapshot);

  while (remaining.some((s) => s.missing > 0)) {
    // Il posto più difficile adesso (le scelte fatte cambiano chi resta possibile).
    let best: { slot: Slot; ok: Candidate[] } | null = null;
    for (const slot of remaining) {
      if (slot.missing === 0) continue;
      const { ok } = candidatesFor(snapshot, assignments, slot);
      if (ok.length === 0) continue;
      const harder =
        !best ||
        ok.length < best.ok.length ||
        (ok.length === best.ok.length &&
          (slot.shift.startsAt.localeCompare(best.slot.shift.startsAt) || slot.shift.id.localeCompare(best.slot.shift.id) || (slot.roleId ?? "").localeCompare(best.slot.roleId ?? "")) < 0);
      if (harder) best = { slot, ok };
    }
    if (!best) break; // i posti rimasti non hanno candidati

    const chosen = best.ok[0]!;
    assignments.push({
      shiftId: best.slot.shift.id,
      venueMemberId: chosen.person.venueMemberId,
      roleId: best.slot.roleId,
      reason: reasonFor(chosen, best.slot, options),
      warnings: chosen.warnings,
    });
    best.slot.missing -= 1;
  }

  const uncovered = remaining
    .filter((s) => s.missing > 0)
    .map((slot) => ({
      shiftId: slot.shift.id,
      roleId: slot.roleId,
      missing: slot.missing,
      reason: uncoveredReason(candidatesFor(snapshot, assignments, slot).blocked, slot, snapshot),
    }));

  return { assignments, uncovered };
}
