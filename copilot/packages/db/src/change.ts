import {
  blockingOnly,
  planningShiftOf,
  validateAssignment,
  type Assignment,
  type NewShift,
  type PlanningShift,
  type PlanningSnapshot,
} from "@copilot/planner";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getManagedVenues } from "./context.js";
import { readRoleNames } from "./prepare.js";

// Cambiare la bozza dalla chat (dopo M4): «metti Carlo martedì al posto di Andrea»,
// «togli Andrea da martedì», «metti Carlo al pranzo di giovedì», anche più cose insieme. Il modello passa i nomi
// come li ha scritti il manager; qui si trovano persona, giorno e turno, si ricontrollano
// le regole e nasce una nuova versione della bozza (la precedente diventa «superata»).

/** Una modifica, con i nomi e il giorno come li ha scritti il manager. */
export interface ProposalChange {
  /** Chi mettere (o chi togliere, con remove). */
  person: string;
  /** «martedì» oppure "AAAA-MM-GG". */
  day: string;
  /** Il nome del turno («Pranzo») o l'orario («11:00»), se quel giorno ce n'è più d'uno. */
  shift?: string;
  /** Chi lascia il posto a `person`. */
  replace?: string;
  /** Togli `person` da quel giorno, senza mettere nessuno. */
  remove?: boolean;
}

export interface ChangeProposalInput {
  venueId: string;
  /** Il lunedì della settimana della bozza; senza, l'ultima bozza da decidere della sede. */
  weekStart?: string;
  /** Una o più modifiche: tutte o nessuna, in una sola versione nuova. */
  changes: ProposalChange[];
}

export type ChangeErrorCode =
  | "no_changes"
  | "week_start_not_monday"
  | "not_allowed"
  | "no_pending_proposal"
  | "unknown_day"
  | "unknown_person"
  | "ambiguous_person"
  | "not_in_proposal"
  | "which_shift"
  | "no_open_slot"
  | "already_there"
  | "rule_violation";

export class ChangeError extends Error {
  constructor(
    readonly code: ChangeErrorCode,
    /** Cosa serve al modello per chiedere o spiegare: nomi possibili, turni del giorno, regole violate. */
    readonly details: string[] = [],
  ) {
    super(code);
    this.name = "ChangeError";
  }
}

export interface ChangeProposalResult {
  proposalId: string;
  weekStart: string;
  /** Le modifiche in parole: «Carlo al posto di Andrea · martedì 15 dicembre, Pranzo 11:00–15:00». */
  changes: string[];
  covered: number;
  uncoveredPositions: number;
  /** Avvisi della scelta (ore oltre il contratto, richiesta in attesa). */
  warnings: string[];
}

interface StoredAssignment {
  shiftId?: string;
  shiftKey?: string;
  venueMemberId: string;
  roleId: string | null;
  reason: string;
  warnings: { rule: string; message: string }[];
}
interface StoredUncovered {
  shiftId?: string;
  shiftKey?: string;
  roleId: string | null;
  missing: number;
  reason: string;
}
interface StoredPayload {
  newShifts?: NewShift[];
  assignments: StoredAssignment[];
  uncovered: StoredUncovered[];
}

const DAYS = ["lunedi", "martedi", "mercoledi", "giovedi", "venerdi", "sabato", "domenica"];
const DAY_MS = 86_400_000;
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

const normalize = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[«»"'“”.,]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

const mondayOf = (day: string) => {
  const dow = new Date(`${day}T00:00:00Z`).getUTCDay() || 7;
  return addDays(day, 1 - dow);
};

/** Il giorno della settimana della bozza: dal nome («martedì», «mar») o dalla data. */
export function dayOfWeek(weekStart: string, day: string): string | null {
  const iso = day.trim().match(/^\d{4}-\d{2}-\d{2}$/)?.[0];
  if (iso) return iso >= weekStart && iso <= addDays(weekStart, 6) ? iso : null;
  const word = normalize(day).split(" ")[0] ?? "";
  if (word.length < 3) return null;
  const index = DAYS.findIndex((d) => d.startsWith(word));
  return index < 0 ? null : addDays(weekStart, index);
}

/** La persona dal nome detto dal manager: nome intero, oppure un nome o cognome se è uno solo. */
export function findPerson<T extends { name: string }>(people: readonly T[], said: string): T | T[] {
  const wanted = normalize(said);
  const exact = people.filter((p) => normalize(p.name) === wanted);
  if (exact.length === 1) return exact[0]!;
  const words = wanted.split(" ").filter(Boolean);
  const matches = people.filter((p) => {
    const parts = normalize(p.name).split(" ");
    return words.length > 0 && words.every((w) => parts.some((part) => part.startsWith(w)));
  });
  return matches.length === 1 ? matches[0]! : matches;
}

const DATE_LABEL = new Intl.DateTimeFormat("it-IT", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const hhmm = (instant: string) => instant.slice(11, 16);
const shiftText = (s: PlanningShift) => `${s.title} ${hhmm(s.startsAt)}–${hhmm(s.endsAt)}`;
const refOf = (a: { shiftId?: string; shiftKey?: string }) => a.shiftId ?? a.shiftKey ?? "";

export async function changeProposal(supabase: SupabaseClient, request: ChangeProposalInput): Promise<ChangeProposalResult> {
  const { venueId } = request;
  if (request.changes.length === 0) throw new ChangeError("no_changes");
  if (request.weekStart && new Date(`${request.weekStart}T00:00:00Z`).getUTCDay() !== 1) throw new ChangeError("week_start_not_monday");
  if (!(await getManagedVenues(supabase, "shifts")).some((v) => v.id === venueId)) throw new ChangeError("not_allowed");

  // La bozza da decidere di quella settimana; senza settimana, l'ultima nata nella sede
  // («metti Carlo martedì» subito dopo averla preparata).
  // Senza settimana ma con una data in una modifica: la settimana di quella data.
  const dated = request.changes.map((c) => c.day.trim().match(/^\d{4}-\d{2}-\d{2}$/)?.[0]).find(Boolean);
  const wantedWeek = request.weekStart ?? (dated ? mondayOf(dated) : undefined);
  let query = supabase.from("ai_proposals").select("id, week_start, payload").eq("venue_id", venueId).eq("status", "pending");
  if (wantedWeek) query = query.eq("week_start", wantedWeek);
  const { data: row, error } = await query.order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(error.message);
  if (!row) throw new ChangeError("no_pending_proposal");
  const weekStart = row.week_start as string;
  const payload = row.payload as StoredPayload;

  const { data: snapshot, error: snapError } = await supabase.rpc("copilot_planning_snapshot", { p_venue: venueId, p_week_start: weekStart });
  if (snapError) throw new Error(snapError.message);
  const snap = snapshot as PlanningSnapshot;
  const keys = new Set((payload.newShifts ?? []).map((s) => s.key));
  snap.shifts = [...snap.shifts, ...(payload.newShifts ?? []).map(planningShiftOf)];
  const roleNames = await readRoleNames(supabase, venueId);

  const personOf = (said: string) => {
    const found = findPerson(snap.people, said);
    if (Array.isArray(found)) {
      if (found.length === 0) throw new ChangeError("unknown_person", [said, ...snap.people.map((p) => p.name)]);
      throw new ChangeError("ambiguous_person", found.map((p) => p.name));
    }
    return found;
  };
  const shiftById = new Map(snap.shifts.map((s) => [s.id, s]));
  const assignments = [...payload.assignments];
  const changes: string[] = [];
  const warnings: string[] = [];

  for (const input of request.changes) {
    const date = dayOfWeek(weekStart, input.day);
    if (!date) throw new ChangeError("unknown_day", [input.day]);
    // Il turno detto dal manager («Pranzo», «11:00»). Se non corrisponde a nessun turno di
    // quel giorno (il modello ci mette a volte la data o il nome), non si filtra.
    const named = input.shift ? normalize(input.shift) : null;
    const byName = (s: PlanningShift) =>
      !!named && (normalize(s.title).includes(named) || hhmm(s.startsAt).startsWith(named.replace(".", ":")));
    const wantedShift = named && snap.shifts.some((s) => s.date === date && byName(s)) ? named : null;
    const shiftMatches = (s: PlanningShift) => !wantedShift || byName(s);
    const dayShifts = snap.shifts.filter((s) => s.date === date && shiftMatches(s));

    /** La riga della bozza di una persona quel giorno (nel turno indicato, se c'è). */
    const rowOf = (venueMemberId: string, who: string) => {
      const sameDay = assignments
        .map((a, i) => ({ a, i, s: shiftById.get(refOf(a)) }))
        .filter((x) => x.a.venueMemberId === venueMemberId && x.s?.date === date);
      // Il turno detto restringe solo se la persona c'è davvero in quel turno.
      const inShift = sameDay.filter((x) => shiftMatches(x.s!));
      const rows = inShift.length > 0 ? inShift : sameDay;
      if (rows.length === 0) throw new ChangeError("not_in_proposal", [who]);
      if (rows.length > 1) throw new ChangeError("which_shift", rows.map((x) => shiftText(x.s!)));
      return rows[0]!;
    };

    const dateText = DATE_LABEL.format(new Date(`${date}T00:00:00Z`));

    if (input.remove) {
      const person = personOf(input.person);
      const found = rowOf(person.venueMemberId, person.name);
      assignments.splice(found.i, 1);
      changes.push(`${person.name} tolto dalla bozza · ${dateText}, ${shiftText(found.s!)}`);
    } else {
      const person = personOf(input.person);
      let target: { shift: PlanningShift; roleId: string | null };
      let replaced: string | null = null;

      if (input.replace) {
        const out = personOf(input.replace);
        const found = rowOf(out.venueMemberId, out.name);
        assignments.splice(found.i, 1);
        target = { shift: found.s!, roleId: found.a.roleId };
        replaced = out.name;
      } else {
        // Il turno di quel giorno con un posto libero per un ruolo che la persona ha.
        const options = dayShifts.flatMap((s) => {
          const taken = (roleId: string | null) =>
            s.assignments.filter((a) => roleId === null || a.roleId === roleId).length +
            assignments.filter((a) => refOf(a) === s.id && (roleId === null || a.roleId === roleId)).length;
          if (s.requirements.length === 0) return s.positionsTotal > taken(null) ? [{ shift: s, roleId: null }] : [];
          return s.requirements
            .filter((r) => person.roleIds.includes(r.roleId) && r.count > taken(r.roleId))
            .map((r) => ({ shift: s, roleId: r.roleId as string | null }));
        });
        if (options.length === 0) throw new ChangeError("no_open_slot", dayShifts.map(shiftText));
        if (new Set(options.map((o) => o.shift.id)).size > 1) {
          throw new ChangeError("which_shift", [...new Set(options.map((o) => shiftText(o.shift)))]);
        }
        target = options[0]!;
      }

      if (assignments.some((a) => refOf(a) === target.shift.id && a.venueMemberId === person.venueMemberId)) {
        throw new ChangeError("already_there", [person.name]);
      }
      const candidate: Assignment = { shiftId: target.shift.id, venueMemberId: person.venueMemberId, roleId: target.roleId };
      const others: Assignment[] = assignments.map((a) => ({ shiftId: refOf(a), venueMemberId: a.venueMemberId, roleId: a.roleId }));
      const violations = validateAssignment(snap, others, candidate);
      const blocking = blockingOnly(violations);
      if (blocking.length > 0) throw new ChangeError("rule_violation", blocking.map((v) => v.message));
      const soft = violations.filter((v) => !blocking.includes(v));
      warnings.push(...soft.map((v) => v.message));

      const ref = keys.has(target.shift.id) ? { shiftKey: target.shift.id } : { shiftId: target.shift.id };
      assignments.push({
        ...ref,
        venueMemberId: person.venueMemberId,
        roleId: target.roleId,
        reason: replaced ? `Scelta del manager, al posto di ${replaced}.` : "Scelta del manager.",
        warnings: soft.map((v) => ({ rule: v.rule, message: v.message })),
      });
      const role = target.roleId ? roleNames[target.roleId] : null;
      changes.push(`${person.name}${replaced ? ` al posto di ${replaced}` : ""}${role ? ` (${role})` : ""} · ${dateText}, ${shiftText(target.shift)}`);
    }
  }

  // I posti scoperti si ricontano: quelli di prima tengono il loro motivo.
  const previous = new Map(payload.uncovered.map((u) => [`${refOf(u)}|${u.roleId ?? ""}`, u.reason]));
  const uncovered: StoredUncovered[] = [];
  for (const s of snap.shifts) {
    const slots = s.requirements.length > 0 ? s.requirements.map((r) => ({ roleId: r.roleId as string | null, count: r.count })) : [{ roleId: null, count: s.positionsTotal }];
    for (const slot of slots) {
      const taken =
        s.assignments.filter((a) => slot.roleId === null || a.roleId === slot.roleId).length +
        assignments.filter((a) => refOf(a) === s.id && (slot.roleId === null || a.roleId === slot.roleId)).length;
      if (slot.count <= taken) continue;
      const ref = keys.has(s.id) ? { shiftKey: s.id } : { shiftId: s.id };
      uncovered.push({
        ...ref,
        roleId: slot.roleId,
        missing: slot.count - taken,
        reason: previous.get(`${s.id}|${slot.roleId ?? ""}`) ?? "Posto lasciato libero dal manager.",
      });
    }
  }

  const { data: proposalId, error: createError } = await supabase.rpc("create_copilot_proposal", {
    p_venue: venueId,
    p_week_start: weekStart,
    p_payload: { newShifts: payload.newShifts ?? [], assignments, uncovered },
  });
  if (createError) throw new Error(createError.message);

  return {
    proposalId: proposalId as string,
    weekStart,
    changes,
    covered: assignments.length,
    uncoveredPositions: uncovered.reduce((n, u) => n + u.missing, 0),
    warnings,
  };
}
