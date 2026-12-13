import {
  newShiftsFor,
  planWeek,
  type NewShift,
  type Plan,
  type PlanningSnapshot,
  type ShiftTemplate,
  type SkippedDay,
  type SourceShift,
  type Weekday,
} from "@copilot/planner";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getManagedVenues } from "./context.js";

// Preparare la bozza di una settimana (M3, M3b, M4). Una sola logica per due strade:
// il Copilot in chat (tool MCP propose_schedule) e il pulsante in Turni (API, senza LLM).
// Il pianificatore deterministico (packages/planner) sceglie; la bozza si salva in
// ai_proposals e NON cambia i turni finché un manager non la approva.

const hhmm = (time: string) => time.slice(0, 5);

interface TemplateRow {
  id: string;
  name: string;
  start_time: string;
  end_time: string;
  break_minutes: number;
  require_confirmation: boolean;
  role_targets: { role_id: string; count: number }[];
}

/** I modelli della sede, con i soli ruoli ancora attivi (un modello è un precompilato, non un vincolo). */
export async function readTemplates(supabase: SupabaseClient, venueId: string, roleNames: Record<string, string>) {
  const { data, error } = await supabase
    .from("shift_templates")
    .select("id, name, start_time, end_time, break_minutes, require_confirmation, role_targets")
    .eq("venue_id", venueId)
    .order("start_time")
    .order("name");
  if (error) throw new Error(error.message);
  return (data as TemplateRow[]).map(
    (t): ShiftTemplate => ({
      id: t.id,
      name: t.name,
      startTime: hhmm(t.start_time),
      endTime: hhmm(t.end_time),
      breakMinutes: t.break_minutes,
      requireConfirmation: t.require_confirmation,
      roleTargets: (t.role_targets ?? [])
        .filter((r) => r.count > 0 && r.role_id in roleNames)
        .map((r) => ({ roleId: r.role_id, count: r.count })),
    }),
  );
}

/** I ruoli attivi della sede: id → nome. */
export async function readRoleNames(supabase: SupabaseClient, venueId: string): Promise<Record<string, string>> {
  const { data, error } = await supabase.from("venue_roles").select("id, name").eq("venue_id", venueId).is("archived_at", null);
  if (error) throw new Error(error.message);
  return Object.fromEntries((data ?? []).map((r: { id: string; name: string }) => [r.id, r.name]));
}

/** Tutti i turni della settimana nella sede (in bozza e pubblicati): per non creare doppioni. */
async function readWeekShifts(supabase: SupabaseClient, venueId: string, from: string, to: string) {
  const { data, error } = await supabase
    .from("shifts")
    .select("date, start_time, end_time, title")
    .eq("venue_id", venueId)
    .gte("date", from)
    .lte("date", to)
    .neq("status", "cancelled");
  if (error) throw new Error(error.message);
  return (data as { date: string; start_time: string; end_time: string; title: string }[]).map((s) => ({
    date: s.date,
    startTime: hhmm(s.start_time),
    endTime: hhmm(s.end_time),
    title: s.title,
  }));
}

interface SourceRow {
  date: string;
  title: string;
  start_time: string;
  end_time: string;
  break_minutes: number;
  require_confirmation: boolean;
  positions_total: number;
  requirements: { role_id: string; count: number }[];
}

/**
 * I turni veri di un'altra settimana, da ripetere: non quelli annullati, non i fuori turno
 * nati da una timbratura, non quelli registrati a posteriori. Solo ruoli ancora attivi.
 */
async function readSourceWeek(
  supabase: SupabaseClient,
  venueId: string,
  weekStart: string,
  roleNames: Record<string, string>,
): Promise<SourceShift[]> {
  const to = new Date(Date.parse(`${weekStart}T00:00:00Z`) + 6 * 86_400_000).toISOString().slice(0, 10);
  const { data, error } = await supabase
    .from("shifts")
    .select("date, title, start_time, end_time, break_minutes, require_confirmation, positions_total, requirements:shift_role_requirements(role_id, count)")
    .eq("venue_id", venueId)
    .gte("date", weekStart)
    .lte("date", to)
    .neq("status", "cancelled")
    .eq("unplanned", false)
    .is("recorded_at", null);
  if (error) throw new Error(error.message);
  return (data as unknown as SourceRow[]).map((s) => ({
    date: s.date,
    title: s.title,
    startTime: hhmm(s.start_time),
    endTime: hhmm(s.end_time),
    breakMinutes: s.break_minutes,
    requireConfirmation: s.require_confirmation,
    roleTargets: (s.requirements ?? []).filter((r) => r.role_id in roleNames).map((r) => ({ roleId: r.role_id, count: r.count })),
    positionsTotal: s.positions_total,
  }));
}

export interface WeekTemplateRow {
  id: string;
  name: string;
  shifts: (Omit<SourceShift, "date"> & { weekday: number })[];
}

/** I modelli di settimana della sede (M4): settimane riuscite salvate con un nome. */
export async function readWeekTemplates(supabase: SupabaseClient, venueId: string): Promise<WeekTemplateRow[]> {
  const { data, error } = await supabase.from("week_templates").select("id, name, shifts").eq("venue_id", venueId).order("name");
  if (error) throw new Error(error.message);
  return data as WeekTemplateRow[];
}

/** Per confrontare i nomi: minuscole, senza accenti, virgolette e spazi in più. */
const normalizeName = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[«»"'“”]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

/**
 * Il modello di settimana chiesto dal manager: per id oppure per nome («Settimana normale»).
 * Il modello linguistico copia male gli UUID, il nome detto dal manager invece è affidabile.
 */
export function findWeekTemplate<T extends { id: string; name: string }>(templates: readonly T[], ref: string): T | undefined {
  const byId = templates.find((t) => t.id === ref.trim());
  if (byId) return byId;
  const wanted = normalizeName(ref).replace(/^(il |la )?(modello )?(di settimana )?/, "");
  const exact = templates.filter((t) => normalizeName(t.name) === wanted);
  if (exact.length === 1) return exact[0];
  const partial = templates.filter((t) => normalizeName(t.name).includes(wanted) || wanted.includes(normalizeName(t.name)));
  return partial.length === 1 ? partial[0] : undefined;
}

/** Un modello di settimana come «settimana di origine» con le date della settimana da preparare. */
function weekTemplateShifts(template: WeekTemplateRow, weekStart: string, roleNames: Record<string, string>): SourceShift[] {
  return template.shifts.map(({ weekday, ...s }) => ({
    ...s,
    date: new Date(Date.parse(`${weekStart}T00:00:00Z`) + (weekday - 1) * 86_400_000).toISOString().slice(0, 10),
    roleTargets: s.roleTargets.filter((r) => r.roleId in roleNames),
  }));
}

export type ProposalSource = "chat" | "button";

export interface PrepareWeekInput {
  venueId: string;
  /** Il lunedì della settimana da preparare. */
  weekStart: string;
  /** Modelli di turno e i giorni detti dal manager. */
  templates?: { templateId: string; days: Weekday[] }[];
  /** Il lunedì di un'altra settimana da ripetere. */
  copyFromWeek?: string;
  /** Un modello di settimana, per id o per nome. */
  weekTemplate?: string;
  source?: ProposalSource;
}

export type PrepareErrorCode =
  | "week_start_not_monday"
  | "copy_not_monday"
  | "copy_same_week"
  | "copy_and_week_template"
  | "not_allowed"
  | "workspace_read_only"
  | "unknown_template"
  | "unknown_week_template";

export class PrepareError extends Error {
  constructor(
    readonly code: PrepareErrorCode,
    /** Per unknown_week_template: i modelli di settimana della sede. */
    readonly weekTemplateNames: string[] = [],
  ) {
    super(code);
    this.name = "PrepareError";
  }
}

/** Perché non è nata nessuna bozza (non è un errore: non c'era niente da fare). */
export type NothingReason = "empty_source" | "nothing_to_create" | "no_draft_shifts" | "all_covered";

export type PrepareWeekResult =
  | {
      status: "created";
      proposalId: string;
      weekStart: string;
      newShifts: NewShift[];
      skipped: SkippedDay[];
      plan: Plan;
      /** La settimana pianificata, con i turni nuovi (id = chiave n1, n2…). */
      snapshot: PlanningSnapshot;
      roleNames: Record<string, string>;
    }
  | { status: "nothing"; reason: NothingReason; skipped: SkippedDay[] };

const isMonday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay() === 1;

export async function prepareWeek(supabase: SupabaseClient, input: PrepareWeekInput): Promise<PrepareWeekResult> {
  const { venueId, weekStart, templates: chosen, copyFromWeek, weekTemplate, source = "chat" } = input;
  if (!isMonday(weekStart)) throw new PrepareError("week_start_not_monday");
  if (copyFromWeek && !isMonday(copyFromWeek)) throw new PrepareError("copy_not_monday");
  if (copyFromWeek === weekStart) throw new PrepareError("copy_same_week");
  if (copyFromWeek && weekTemplate) throw new PrepareError("copy_and_week_template");
  if (!(await getManagedVenues(supabase, "shifts")).some((v) => v.id === venueId)) throw new PrepareError("not_allowed");

  const { data: snapshot, error } = await supabase.rpc("copilot_planning_snapshot", { p_venue: venueId, p_week_start: weekStart });
  if (error) {
    if (error.message === "workspace_read_only") throw new PrepareError("workspace_read_only");
    throw new Error(error.message);
  }
  const snap = snapshot as PlanningSnapshot;
  const roleNames = await readRoleNames(supabase, venueId);

  // Turni nuovi: dai modelli (nei giorni detti dal manager) e/o da un'altra settimana.
  let newShifts: NewShift[] = [];
  let skipped: SkippedDay[] = [];
  const createsShifts = Boolean(chosen?.length || copyFromWeek || weekTemplate);
  if (createsShifts) {
    let templates: ShiftTemplate[] = [];
    if (chosen?.length) {
      templates = await readTemplates(supabase, venueId, roleNames);
      if (chosen.some((c) => !templates.some((t) => t.id === c.templateId))) throw new PrepareError("unknown_template");
    }
    let sourceShifts: SourceShift[] = [];
    let sourceWeek = weekStart;
    if (copyFromWeek) {
      sourceShifts = await readSourceWeek(supabase, venueId, copyFromWeek, roleNames);
      sourceWeek = copyFromWeek;
      if (sourceShifts.length === 0) return { status: "nothing", reason: "empty_source", skipped: [] };
    } else if (weekTemplate) {
      const all = await readWeekTemplates(supabase, venueId);
      const template = findWeekTemplate(all, weekTemplate);
      if (!template) throw new PrepareError("unknown_week_template", all.map((t) => t.name));
      sourceShifts = weekTemplateShifts(template, weekStart, roleNames);
    }
    const expanded = newShiftsFor({
      weekStart,
      closedDates: snap.closedDates,
      existing: await readWeekShifts(supabase, venueId, snap.week.from, snap.week.to),
      ...(chosen?.length ? { templates: { available: templates, plan: chosen } } : {}),
      ...(sourceShifts.length > 0 ? { copyFrom: { weekStart: sourceWeek, shifts: sourceShifts } } : {}),
    });
    newShifts = expanded.newShifts;
    skipped = expanded.skipped;
    snap.shifts = [...snap.shifts, ...expanded.planningShifts];
  }

  if (snap.shifts.length === 0) {
    return { status: "nothing", reason: createsShifts ? "nothing_to_create" : "no_draft_shifts", skipped };
  }

  const plan = planWeek(snap, { roleNames });
  if (newShifts.length === 0 && plan.assignments.length === 0 && plan.uncovered.length === 0) {
    return { status: "nothing", reason: "all_covered", skipped };
  }

  // I turni nuovi si riconoscono dalla chiave: nella bozza diventano shiftKey.
  const keys = new Set(newShifts.map((s) => s.key));
  const ref = (shiftId: string) => (keys.has(shiftId) ? { shiftKey: shiftId } : { shiftId });
  const payload = {
    newShifts,
    assignments: plan.assignments.map((a) => ({
      ...ref(a.shiftId),
      venueMemberId: a.venueMemberId,
      roleId: a.roleId,
      reason: a.reason,
      warnings: a.warnings.map((w) => ({ rule: w.rule, message: w.message })),
    })),
    uncovered: plan.uncovered.map((u) => ({ ...ref(u.shiftId), roleId: u.roleId, missing: u.missing, reason: u.reason })),
  };
  const { data: proposalId, error: createError } = await supabase.rpc("create_copilot_proposal", {
    p_venue: venueId,
    p_week_start: weekStart,
    p_payload: payload,
    ...(source === "chat" ? {} : { p_source: source }),
  });
  if (createError) throw new Error(createError.message);

  return { status: "created", proposalId: proposalId as string, weekStart, newShifts, skipped, plan, snapshot: snap, roleNames };
}
