import { candidatesFor, weeklyContractMinutes, type PlanningShift, type PlanningSnapshot } from "@copilot/planner";
import type { SupabaseClient } from "@supabase/supabase-js";
import { findPerson } from "./change.js";
import { getManagedVenues } from "./context.js";
import { readRoleNames } from "./prepare.js";

// US-09 · Chi può coprire un posto: «chi può sostituire Sara sabato a cena?». Sola lettura.
// Le regole sono quelle della bozza (R1–R8, packages/planner) e l'ordine è quello del
// pianificatore: prima chi non ha avvisi, poi chi è più lontano dalle ore da contratto,
// poi chi ha meno ore nella settimana. Il turno può essere in bozza o già pubblicato: le
// persone sono già assegnate davvero, quindi la scelta la fa il manager in Turni.

export interface FindReplacementsInput {
  venueId: string;
  /** Il giorno del turno, AAAA-MM-GG. */
  date: string;
  /** Il turno («Cena» o «18:00»), se quel giorno ce n'è più d'uno. */
  shift?: string;
  /** Chi va sostituito, come l'ha scritto il manager. */
  person?: string;
  /** Il ruolo da coprire («Sala»), se il turno ne chiede più d'uno e non c'è una persona da sostituire. */
  role?: string;
}

export type ReplacementErrorCode =
  | "not_allowed"
  | "no_shift"
  | "which_shift"
  | "unknown_person"
  | "ambiguous_person"
  | "not_on_shift"
  | "unknown_role"
  | "which_role"
  | "shift_full";

export class ReplacementError extends Error {
  constructor(
    readonly code: ReplacementErrorCode,
    /** Cosa serve al modello per chiedere o spiegare: turni del giorno, nomi, ruoli. */
    readonly details: string[] = [],
  ) {
    super(code);
    this.name = "ReplacementError";
  }
}

export interface ReplacementCandidate {
  name: string;
  /** Ore nella settimana del turno, in tutte le sedi («12 h 30 min»). */
  weekHours: string;
  /** Ore da contratto a settimana, solo se chi chiede ha il permesso «Team». */
  contractHours: string | null;
  /** Avvisi: la scelta è ammessa, ma il manager deve saperlo (ore oltre il contratto, richiesta in attesa). */
  warnings: string[];
}

export interface FindReplacementsResult {
  /** «sabato 19 dicembre, Cena 18:00–23:00». */
  shift: string;
  published: boolean;
  role: string | null;
  replacing: string | null;
  /** In ordine: il primo è il più indicato. Al massimo 5. */
  candidates: ReplacementCandidate[];
  /** Chi ha il ruolo ma non può, con il motivo (assente, già in turno, riposo, ore massime). Al massimo 8. */
  unavailable: { name: string; reason: string }[];
}

interface ShiftRow {
  id: string;
  date: string;
  start_time: string;
  end_time: string;
  title: string | null;
  published_at: string | null;
  positions_total: number | null;
  requirements: { role_id: string; count: number }[] | null;
  assignments: { id: string; venue_member_id: string; role_id: string | null; status: string }[] | null;
}

const MAX_CANDIDATES = 5;
const MAX_UNAVAILABLE = 8;
const DAY_MS = 86_400_000;
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const mondayOf = (day: string) => addDays(day, 1 - (new Date(`${day}T00:00:00Z`).getUTCDay() || 7));
const DATE_LABEL = new Intl.DateTimeFormat("it-IT", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const hhmm = (time: string) => time.slice(0, 5);

const normalize = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[«»"'“”.,]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

function hours(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** Il turno come lo vede il pianificatore, con gli istanti calcolati come shift_ends_at (mezzanotte compresa). */
function planningShift(row: ShiftRow): PlanningShift {
  const crosses = row.end_time <= row.start_time;
  return {
    id: row.id,
    title: row.title ?? "Turno",
    date: row.date,
    startsAt: `${row.date}T${row.start_time}`,
    endsAt: `${crosses ? addDays(row.date, 1) : row.date}T${row.end_time}`,
    positionsTotal: row.positions_total ?? 0,
    requirements: (row.requirements ?? []).map((r) => ({ roleId: r.role_id, count: r.count })),
    assignments: (row.assignments ?? [])
      .filter((a) => a.status === "assigned" || a.status === "confirmed")
      .map((a) => ({ id: a.id, venueMemberId: a.venue_member_id, roleId: a.role_id, status: a.status })),
  };
}

const shiftText = (row: ShiftRow) => `${row.title ?? "Turno"} ${hhmm(row.start_time)}–${hhmm(row.end_time)}`;

export async function findReplacements(supabase: SupabaseClient, input: FindReplacementsInput): Promise<FindReplacementsResult> {
  const { venueId, date } = input;
  if (!(await getManagedVenues(supabase, "shifts")).some((v) => v.id === venueId)) throw new ReplacementError("not_allowed");

  const weekStart = mondayOf(date);
  const [{ data: snapshot, error: snapError }, { data: rows, error: shiftError }, roleNames] = await Promise.all([
      supabase.rpc("copilot_planning_snapshot", { p_venue: venueId, p_week_start: weekStart }),
    supabase
        .from("shifts")
        .select(
          "id, date, start_time, end_time, title, published_at, positions_total, " +
            "requirements:shift_role_requirements(role_id, count), assignments:shift_assignments(id, venue_member_id, role_id, status)",
        )
        .eq("venue_id", venueId)
        .eq("date", date)
        .neq("status", "cancelled")
        .order("start_time"),
      readRoleNames(supabase, venueId),
    ]);
  if (snapError) throw new Error(snapError.message);
  if (shiftError) throw new Error(shiftError.message);
  const snap = snapshot as PlanningSnapshot;
  const dayShifts = (rows ?? []) as unknown as ShiftRow[];
  if (dayShifts.length === 0) throw new ReplacementError("no_shift", [DATE_LABEL.format(new Date(`${date}T00:00:00Z`))]);

  // Chi va sostituito (se il manager l'ha detto).
  let replaced: (typeof snap.people)[number] | null = null;
  if (input.person) {
    const found = findPerson(snap.people, input.person);
    if (Array.isArray(found)) {
      if (found.length === 0) throw new ReplacementError("unknown_person", [input.person]);
      throw new ReplacementError("ambiguous_person", found.map((p) => p.name));
    }
    replaced = found;
  }

  // Il turno: quello detto dal manager; se no, quello in cui lavora chi va sostituito; se no, l'unico del giorno.
  const named = input.shift ? normalize(input.shift) : null;
  const byName = (r: ShiftRow) =>
    !!named && (normalize(r.title ?? "").includes(named) || hhmm(r.start_time).startsWith(named.replace(".", ":")));
  let options = named && dayShifts.some(byName) ? dayShifts.filter(byName) : dayShifts;
  if (replaced && options.length > 1) {
    const withPerson = options.filter((r) => (r.assignments ?? []).some((a) => a.venue_member_id === replaced!.venueMemberId));
    if (withPerson.length > 0) options = withPerson;
  }
  if (options.length > 1) throw new ReplacementError("which_shift", options.map(shiftText));
  const row = options[0]!;
  const target = planningShift(row);

  // Il ruolo da coprire: quello di chi va sostituito, o quello detto, o l'unico con posti liberi.
  let roleId: string | null = null;
  if (replaced) {
    const own = target.assignments.find((a) => a.venueMemberId === replaced!.venueMemberId);
    if (!own) throw new ReplacementError("not_on_shift", [replaced.name, shiftText(row)]);
    // Un turno che non chiede ruoli non li chiede neanche a chi sostituisce.
    roleId = target.requirements.length > 0 ? own.roleId : null;
    target.assignments = target.assignments.filter((a) => a !== own);
  } else if (input.role) {
    const wanted = normalize(input.role);
    const match = Object.entries(roleNames).find(([, name]) => normalize(name) === wanted || normalize(name).startsWith(wanted));
    if (!match) throw new ReplacementError("unknown_role", [input.role, ...Object.values(roleNames)]);
    roleId = match[0];
  } else if (target.requirements.length > 0) {
    const open = target.requirements.filter((r) => target.assignments.filter((a) => a.roleId === r.roleId).length < r.count);
    if (open.length === 0) throw new ReplacementError("shift_full", [shiftText(row)]);
    if (open.length > 1) throw new ReplacementError("which_role", open.map((r) => roleNames[r.roleId] ?? "ruolo"));
    roleId = open[0]!.roleId;
  } else if (target.assignments.length >= target.positionsTotal) {
    throw new ReplacementError("shift_full", [shiftText(row)]);
  }

  // Lo snapshot con solo questo turno (anche se pubblicato) e senza l'impegno di chi lascia il posto.
  const view: PlanningSnapshot = {
    ...snap,
    shifts: [target],
    commitments: snap.commitments.filter((c) => !(replaced && c.memberId === replaced.memberId && c.shiftId === target.id)),
  };
  const onShift = new Set(target.assignments.map((a) => a.venueMemberId));
  const skip = (venueMemberId: string) => onShift.has(venueMemberId) || venueMemberId === replaced?.venueMemberId;
  const { ok, blocked } = candidatesFor(view, [], { shift: target, roleId });

  return {
    shift: `${DATE_LABEL.format(new Date(`${date}T00:00:00Z`))}, ${shiftText(row)}`,
    published: row.published_at !== null,
    role: roleId ? (roleNames[roleId] ?? null) : null,
    replacing: replaced?.name ?? null,
    candidates: ok
      .filter((c) => !skip(c.person.venueMemberId))
      .slice(0, MAX_CANDIDATES)
      .map((c) => {
        const contract = weeklyContractMinutes(c.person);
        return {
          name: c.person.name,
          weekHours: hours(c.minutes),
          contractHours: contract === null ? null : hours(contract),
          warnings: c.warnings.map((w) => w.message),
        };
      }),
    // Chi non ha il ruolo non è un'informazione utile: restano assenze, sovrapposizioni, riposo, ore.
    unavailable: blocked
      .filter((b) => !skip(b.person.venueMemberId) && !b.violations.some((v) => v.rule === "R2" || v.rule === "R1"))
      .slice(0, MAX_UNAVAILABLE)
      .map((b) => ({ name: b.person.name, reason: b.violations[0]!.message })),
  };
}
