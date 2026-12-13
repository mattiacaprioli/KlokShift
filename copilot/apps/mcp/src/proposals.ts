import { getManagedVenues } from "@copilot/db";
import {
  newShiftsFor,
  planWeek,
  type NewShift,
  type PlanningSnapshot,
  type ShiftTemplate,
  type SkippedDay,
  type SourceShift,
  type Weekday,
} from "@copilot/planner";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { fail, isoDate, NO_VENUE_ACCESS, ok, safely } from "./result.js";

// La bozza dei turni (M3, M3b). Il modello non assegna mai: chiama questi strumenti, il
// pianificatore deterministico (packages/planner) sceglie, la bozza si salva in
// ai_proposals e NON cambia i turni finché un manager non la approva nella dashboard.
// Con i modelli (M3b) la bozza porta anche i turni da creare, nei giorni che ha detto
// il manager: i giorni sono obbligatori, così il modello non li può inventare.
// «Come la settimana scorsa» (M4) ripete la struttura di un'altra settimana: stessi
// turni, persone scelte da capo con le regole di oggi.

const DAY_LABEL = new Intl.DateTimeFormat("it-IT", { weekday: "short", day: "numeric", month: "numeric", timeZone: "UTC" });

/** "mar 15/12 18:00–23:00 Cena" */
function shiftLabel(shift: PlanningSnapshot["shifts"][number]): string {
  const day = DAY_LABEL.format(new Date(`${shift.date}T00:00:00Z`)).replace(",", "");
  return `${day} ${shift.startsAt.slice(11, 16)}–${shift.endsAt.slice(11, 16)} ${shift.title}`;
}

/** Quanti dettagli tornano al modello: abbastanza per spiegare, non tutta la settimana. */
const MAX_LISTED = 25;

const DAYS = ["lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato", "domenica"] as const;
const weekdayOf = (day: (typeof DAYS)[number]) => (DAYS.indexOf(day) + 1) as Weekday;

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
async function readTemplates(supabase: SupabaseClient, venueId: string, roleNames: Record<string, string>) {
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
async function readRoleNames(supabase: SupabaseClient, venueId: string): Promise<Record<string, string>> {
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

interface WeekTemplateRow {
  id: string;
  name: string;
  shifts: (Omit<SourceShift, "date"> & { weekday: number })[];
}

/** I modelli di settimana della sede (M4): settimane riuscite salvate con un nome. */
async function readWeekTemplates(supabase: SupabaseClient, venueId: string): Promise<WeekTemplateRow[]> {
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

const WEEKDAY_SHORT = ["lun", "mar", "mer", "gio", "ven", "sab", "dom"];

/** Un modello di settimana come «settimana di origine» con le date della settimana da preparare. */
function weekTemplateShifts(template: WeekTemplateRow, weekStart: string, roleNames: Record<string, string>): SourceShift[] {
  return template.shifts.map(({ weekday, ...s }) => ({
    ...s,
    date: new Date(Date.parse(`${weekStart}T00:00:00Z`) + (weekday - 1) * 86_400_000).toISOString().slice(0, 10),
    roleTargets: s.roleTargets.filter((r) => r.roleId in roleNames),
  }));
}

const DAY_DATE = new Intl.DateTimeFormat("it-IT", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const skippedForModel = (s: SkippedDay) =>
  `${s.templateName} di ${DAY_DATE.format(new Date(`${s.date}T00:00:00Z`))}: ${s.reason}`;

export function registerProposalTools(server: McpServer, supabase: SupabaseClient): void {
  const canPlan = async (venueId: string) => (await getManagedVenues(supabase, "shifts")).some((v) => v.id === venueId);

  server.registerTool(
    "list_shift_templates",
    {
      description:
        "I modelli di turno di una sede (nome, orari, posti per ruolo). Servono per preparare una settimana partendo dai modelli: i modelli NON dicono in quali giorni si usano, quello lo decide il manager.",
      inputSchema: { venueId: z.uuid() },
      annotations: { readOnlyHint: true },
    },
    ({ venueId }) =>
      safely(async () => {
        if (!(await canPlan(venueId))) return fail(NO_VENUE_ACCESS);
        const roleNames = await readRoleNames(supabase, venueId);
        const templates = await readTemplates(supabase, venueId, roleNames);
        return ok({
          templates: templates.map((t) => ({
            templateId: t.id,
            name: t.name,
            startTime: t.startTime,
            endTime: t.endTime,
            positions: t.roleTargets.map((r) => ({ role: roleNames[r.roleId], count: r.count })),
          })),
          note:
            templates.length === 0
              ? "La sede non ha modelli di turno: si creano dalla dashboard, in Turni."
              : "Per usarli servono i giorni di ciascun modello: se il manager non li ha detti, chiediglieli.",
        });
      }),
  );

  server.registerTool(
    "list_week_templates",
    {
      description:
        "I modelli di SETTIMANA di una sede: settimane intere salvate con un nome («Normale», «Estate»), con i loro turni. Diversi dai modelli di turno: qui i giorni ci sono già.",
      inputSchema: { venueId: z.uuid() },
      annotations: { readOnlyHint: true },
    },
    ({ venueId }) =>
      safely(async () => {
        if (!(await canPlan(venueId))) return fail(NO_VENUE_ACCESS);
        const templates = await readWeekTemplates(supabase, venueId);
        return ok({
          weekTemplates: templates.map((t) => ({
            name: t.name,
            shifts: t.shifts.length,
            days: [...new Set(t.shifts.map((s) => s.weekday))].sort().map((d) => WEEKDAY_SHORT[d - 1]).join(", "),
          })),
          note:
            templates.length === 0
              ? "La sede non ha modelli di settimana: si salvano dalla dashboard, in Turni."
              : "Per usarne uno: propose_schedule con weekTemplate = il nome del modello.",
        });
      }),
  );

  server.registerTool(
    "propose_schedule",
    {
      description:
        "Prepara una BOZZA dei turni di una settimana per una sede: riempie i posti scoperti dei turni in bozza; con `templates` crea anche i turni dai modelli nei giorni indicati; con `copyFromWeek` ripete i turni di un'altra settimana; con `weekTemplate` quelli di un modello di settimana (stessi turni, persone scelte da capo). Rispetta le regole della sede, assenze e altri turni. Non cambia i turni: la bozza va approvata dal manager nella dashboard. weekStart è il lunedì della settimana da preparare (AAAA-MM-GG). In `templates` metti solo i giorni che il manager ha detto: se non li ha detti, chiediglieli prima.",
      inputSchema: {
        venueId: z.uuid(),
        weekStart: isoDate,
        templates: z
          .array(
            z.object({
              templateId: z.uuid(),
              days: z.array(z.enum(DAYS)).min(1, "Indica almeno un giorno per ogni modello."),
            }),
          )
          .max(20)
          .optional()
          .describe("Modelli da usare e in quali giorni della settimana, solo se il manager li ha chiesti."),
        copyFromWeek: isoDate
          .optional()
          .describe("Il lunedì di un'altra settimana da ripetere («come questa», «come la scorsa»), solo se il manager l'ha chiesto."),
        weekTemplate: z
          .string()
          .min(1)
          .optional()
          .describe("Il NOME del modello di settimana da usare, come l'ha detto il manager (es. «Settimana normale»), solo se il manager l'ha chiesto."),
      },
      // Scrive solo una bozza (ai_proposals), mai i turni: non è di sola lettura ma non è distruttivo.
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    ({ venueId, weekStart, templates: chosen, copyFromWeek, weekTemplate }) =>
      safely(async () => {
        const isMonday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay() === 1;
        if (!isMonday(weekStart)) return fail("weekStart deve essere un lunedì.");
        if (copyFromWeek && !isMonday(copyFromWeek)) return fail("copyFromWeek deve essere il lunedì della settimana da ripetere.");
        if (copyFromWeek === weekStart) return fail("copyFromWeek è la stessa settimana da preparare: indica un'altra settimana.");
        if (copyFromWeek && weekTemplate) return fail("Usa copyFromWeek oppure weekTemplate, non tutti e due.");
        if (!(await canPlan(venueId))) return fail(NO_VENUE_ACCESS);

        const { data: snapshot, error } = await supabase.rpc("copilot_planning_snapshot", { p_venue: venueId, p_week_start: weekStart });
        if (error) {
          if (error.message === "workspace_read_only") return fail("L'azienda è in sola lettura: non si possono preparare bozze.");
          throw new Error(error.message);
        }
        const snap = snapshot as PlanningSnapshot;
        const roleNames = await readRoleNames(supabase, venueId);

        // Turni nuovi: dai modelli (nei giorni detti dal manager) e/o da un'altra settimana.
        let newShifts: NewShift[] = [];
        let skipped: SkippedDay[] = [];
        if (chosen?.length || copyFromWeek || weekTemplate) {
          let templates: ShiftTemplate[] = [];
          if (chosen?.length) {
            templates = await readTemplates(supabase, venueId, roleNames);
            const unknown = chosen.find((c) => !templates.some((t) => t.id === c.templateId));
            if (unknown) return fail("Un modello indicato non esiste in questa sede: rileggi i modelli con list_shift_templates.");
          }
          let source: SourceShift[] = [];
          let sourceWeek = weekStart;
          if (copyFromWeek) {
            source = await readSourceWeek(supabase, venueId, copyFromWeek, roleNames);
            sourceWeek = copyFromWeek;
            if (source.length === 0) {
              return ok({ proposalId: null, message: "Nella settimana da ripetere non ci sono turni: non c'è niente da copiare." });
            }
          } else if (weekTemplate) {
            const all = await readWeekTemplates(supabase, venueId);
            const template = findWeekTemplate(all, weekTemplate);
            if (!template) {
              return fail(
                all.length === 0
                  ? "La sede non ha modelli di settimana. Dillo al manager: si salvano dalla dashboard, in Turni."
                  : `Non c'è un modello di settimana «${weekTemplate}». Quelli della sede sono: ${all.map((t) => `«${t.name}»`).join(", ")}. Chiedi al manager quale usare.`,
              );
            }
            source = weekTemplateShifts(template, weekStart, roleNames);
          }
          const expanded = newShiftsFor({
            weekStart,
            closedDates: snap.closedDates,
            existing: await readWeekShifts(supabase, venueId, snap.week.from, snap.week.to),
            ...(chosen?.length
              ? { templates: { available: templates, plan: chosen.map((c) => ({ templateId: c.templateId, days: c.days.map(weekdayOf) })) } }
              : {}),
            ...(source.length > 0 ? { copyFrom: { weekStart: sourceWeek, shifts: source } } : {}),
          });
          newShifts = expanded.newShifts;
          skipped = expanded.skipped;
          snap.shifts = [...snap.shifts, ...expanded.planningShifts];
        }

        if (snap.shifts.length === 0) {
          return ok({
            proposalId: null,
            skipped: skipped.map(skippedForModel),
            message: chosen?.length || copyFromWeek || weekTemplate
              ? "Nessun turno da creare: i giorni sono chiusi o hanno già quei turni."
              : "In quella settimana non ci sono turni in bozza da riempire. Si possono creare dai modelli della sede (list_shift_templates), chiedendo al manager in quali giorni.",
          });
        }

        const plan = planWeek(snap, { roleNames });
        if (newShifts.length === 0 && plan.assignments.length === 0 && plan.uncovered.length === 0) {
          return ok({ proposalId: null, message: "I turni in bozza di quella settimana sono già tutti coperti." });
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
        });
        if (createError) throw new Error(createError.message);

        // Al modello: numeri, posti scoperti e scelte con il motivo. Solo nomi, ruoli e orari.
        const shiftById = new Map(snap.shifts.map((s) => [s.id, s]));
        const nameById = new Map(snap.people.map((p) => [p.venueMemberId, p.name]));
        const roleOf = (id: string | null) => (id ? (roleNames[id] ?? null) : null);
        return ok({
          proposalId,
          weekStart,
          newShifts: newShifts.length,
          covered: plan.assignments.length,
          uncoveredPositions: plan.uncovered.reduce((n, u) => n + u.missing, 0),
          warnings: plan.assignments.reduce((n, a) => n + a.warnings.length, 0),
          skipped: skipped.map(skippedForModel),
          assignments: plan.assignments.slice(0, MAX_LISTED).map((a) => ({
            shift: shiftLabel(shiftById.get(a.shiftId)!),
            newShift: keys.has(a.shiftId),
            person: nameById.get(a.venueMemberId) ?? null,
            role: roleOf(a.roleId),
            reason: a.reason,
            warnings: a.warnings.map((w) => w.message),
          })),
          uncovered: plan.uncovered.slice(0, MAX_LISTED).map((u) => ({
            shift: shiftLabel(shiftById.get(u.shiftId)!),
            role: roleOf(u.roleId),
            missing: u.missing,
            reason: u.reason,
          })),
          note: "È una bozza: i turni (anche quelli nuovi) non cambiano finché un manager non la approva nella dashboard.",
        });
      }),
  );
}
