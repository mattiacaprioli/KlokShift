import {
  ChangeError,
  changeProposal,
  getManagedVenues,
  prepareWeek,
  PrepareError,
  readRoleNames,
  readTemplates,
  readWeekTemplates,
  type ChangeErrorCode,
  type NothingReason,
  type PrepareErrorCode,
  type PrepareWeekResult,
} from "@copilot/db";
import type { PlanningSnapshot, SkippedDay, Weekday } from "@copilot/planner";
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

const WEEKDAY_SHORT = ["lun", "mar", "mer", "gio", "ven", "sab", "dom"];

/** Gli errori della preparazione, detti al modello in modo che sappia cosa fare. */
const PREPARE_ERRORS: Record<PrepareErrorCode, (weekTemplate: string, names: string[]) => string> = {
  week_start_not_monday: () => "weekStart deve essere un lunedì.",
  copy_not_monday: () => "copyFromWeek deve essere il lunedì della settimana da ripetere.",
  copy_same_week: () => "copyFromWeek è la stessa settimana da preparare: indica un'altra settimana.",
  copy_and_week_template: () => "Usa copyFromWeek oppure weekTemplate, non tutti e due.",
  not_allowed: () => NO_VENUE_ACCESS,
  workspace_read_only: () => "L'azienda è in sola lettura: non si possono preparare bozze.",
  unknown_template: () => "Un modello indicato non esiste in questa sede: rileggi i modelli con list_shift_templates.",
  unknown_week_template: (name, names) =>
    names.length === 0
      ? "La sede non ha modelli di settimana. Dillo al manager: si salvano dalla dashboard, in Turni."
      : `Non c'è un modello di settimana «${name}». Quelli della sede sono: ${names.map((n) => `«${n}»`).join(", ")}. Chiedi al manager quale usare.`,
};

const NOTHING: Record<NothingReason, string> = {
  empty_source: "Nella settimana da ripetere non ci sono turni: non c'è niente da copiare.",
  nothing_to_create: "Nessun turno da creare: i giorni sono chiusi o hanno già quei turni.",
  no_draft_shifts:
    "In quella settimana non ci sono turni in bozza da riempire. Si possono creare dai modelli della sede (list_shift_templates), chiedendo al manager in quali giorni.",
  all_covered: "I turni in bozza di quella settimana sono già tutti coperti.",
};

/** Gli errori di change_proposal: cosa dire o chiedere al manager. */
const CHANGE_ERRORS: Record<ChangeErrorCode, (details: string[]) => string> = {
  no_changes: () => "Indica almeno una modifica in changes.",
  week_start_not_monday: () => "weekStart deve essere il lunedì della settimana della bozza.",
  not_allowed: () => NO_VENUE_ACCESS,
  no_pending_proposal: () =>
    "Per quella settimana non c'è una bozza da decidere. Se il manager vuole, preparane una con propose_schedule.",
  unknown_day: ([day]) => `Il giorno «${day}» non è nella settimana della bozza: chiedi al manager quale giorno intende.`,
  unknown_person: ([said, ...names]) =>
    `Nel team della sede non c'è «${said}». Le persone sono: ${names.join(", ")}. Chiedi al manager chi intende.`,
  ambiguous_person: (names) => `Più persone corrispondono: ${names.join(", ")}. Chiedi al manager quale.`,
  not_in_proposal: ([who]) =>
    `${who} non è nella bozza quel giorno. Le persone già nei turni si cambiano da Turni, nella dashboard.`,
  which_shift: (shifts) => `Quel giorno ci sono più turni: ${shifts.join("; ")}. Chiedi al manager quale.`,
  no_open_slot: (shifts) =>
    shifts.length === 0
      ? "Quel giorno non ci sono turni nella bozza."
      : `Quel giorno non c'è un posto libero per il suo ruolo (turni: ${shifts.join("; ")}). Se il manager vuole sostituire qualcuno, chiedigli chi.`,
  already_there: ([who]) => `${who} è già in quel turno nella bozza.`,
  rule_violation: (messages) => `Non si può: ${messages.join(" ")} Dillo al manager con queste parole.`,
};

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
        let result: PrepareWeekResult;
        try {
          result = await prepareWeek(supabase, {
            venueId,
            weekStart,
            templates: chosen?.map((c) => ({ templateId: c.templateId, days: c.days.map(weekdayOf) })),
            copyFromWeek,
            weekTemplate,
          });
        } catch (err) {
          if (err instanceof PrepareError) return fail(PREPARE_ERRORS[err.code](weekTemplate ?? "", err.weekTemplateNames));
          throw err;
        }

        if (result.status === "nothing") {
          return ok({ proposalId: null, skipped: result.skipped.map(skippedForModel), message: NOTHING[result.reason] });
        }

        // Al modello: numeri, posti scoperti e scelte con il motivo. Solo nomi, ruoli e orari.
        const { plan, snapshot, roleNames, newShifts, skipped } = result;
        const keys = new Set(newShifts.map((s) => s.key));
        const shiftById = new Map(snapshot.shifts.map((s) => [s.id, s]));
        const nameById = new Map(snapshot.people.map((p) => [p.venueMemberId, p.name]));
        const roleOf = (id: string | null) => (id ? (roleNames[id] ?? null) : null);
        return ok({
          proposalId: result.proposalId,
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

  server.registerTool(
    "change_proposal",
    {
      description:
        "Cambia la bozza da decidere di una settimana, come chiede il manager: mettere una persona in un turno, metterla AL POSTO di un'altra (replace), o toglierla (remove). Metti in `changes` tutte le modifiche del messaggio, con i nomi e i giorni come li ha scritti il manager. Ricontrolla le regole e crea una nuova versione della bozza (tutte le modifiche o nessuna). Non cambia orari o note dei turni: quelli si cambiano in Turni.",
      inputSchema: {
        venueId: z.uuid(),
        weekStart: isoDate
          .optional()
          .describe("Una data della settimana della bozza (AAAA-MM-GG), se il manager nomina la settimana o una data; se non la dice, lascialo vuoto: si usa l'ultima bozza."),
        changes: z
          .array(
            z.object({
              person: z.string().min(1).describe("Chi mettere (o chi togliere con remove), come l'ha scritto il manager."),
              day: z.string().min(1).describe("Il giorno: «martedì» oppure AAAA-MM-GG."),
              shift: z.string().min(1).optional().describe("Il turno («Pranzo» o «11:00»), solo se il manager l'ha detto."),
              replace: z.string().min(1).optional().describe("Chi lascia il posto, se il manager ha detto «al posto di …»."),
              remove: z.boolean().optional().describe("true per togliere la persona dalla bozza quel giorno."),
            }),
          )
          .min(1)
          .max(10)
          .describe("Tutte le modifiche chieste nel messaggio, una per voce."),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    (args) =>
      safely(async () => {
        try {
          const result = await changeProposal(supabase, args);
          return ok({
            ...result,
            note: "È una bozza: niente cambia finché un manager non la approva nella dashboard.",
          });
        } catch (err) {
          if (err instanceof ChangeError) return fail(CHANGE_ERRORS[err.code](err.details));
          throw err;
        }
      }),
  );
}
