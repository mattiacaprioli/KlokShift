import { getManagedVenues } from "@copilot/db";
import { planWeek, type PlanningSnapshot } from "@copilot/planner";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { fail, isoDate, NO_VENUE_ACCESS, ok, safely } from "./result.js";

// La bozza dei turni (M3). Il modello non assegna mai: chiama questo strumento, il
// pianificatore deterministico (packages/planner) sceglie, la bozza si salva in
// ai_proposals e NON cambia i turni finché un manager non la approva nella dashboard.

const DAY_LABEL = new Intl.DateTimeFormat("it-IT", { weekday: "short", day: "numeric", month: "numeric", timeZone: "UTC" });

/** "mar 15/12 18:00–23:00 Cena" */
function shiftLabel(shift: PlanningSnapshot["shifts"][number]): string {
  const day = DAY_LABEL.format(new Date(`${shift.date}T00:00:00Z`)).replace(",", "");
  return `${day} ${shift.startsAt.slice(11, 16)}–${shift.endsAt.slice(11, 16)} ${shift.title}`;
}

/** Quanti dettagli tornano al modello: abbastanza per spiegare, non tutta la settimana. */
const MAX_LISTED = 25;

export function registerProposalTools(server: McpServer, supabase: SupabaseClient): void {
  server.registerTool(
    "propose_schedule",
    {
      description:
        "Prepara una BOZZA dei turni di una settimana per una sede: riempie i posti scoperti dei turni in bozza rispettando le regole della sede, assenze e altri turni. Non cambia i turni: la bozza va approvata dal manager nella dashboard. weekStart è il lunedì della settimana (AAAA-MM-GG).",
      inputSchema: { venueId: z.uuid(), weekStart: isoDate },
      // Scrive solo una bozza (ai_proposals), mai i turni: non è di sola lettura ma non è distruttivo.
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    ({ venueId, weekStart }) =>
      safely(async () => {
        if (new Date(`${weekStart}T00:00:00Z`).getUTCDay() !== 1) return fail("weekStart deve essere un lunedì.");
        const venues = await getManagedVenues(supabase, "shifts");
        if (!venues.some((v) => v.id === venueId)) return fail(NO_VENUE_ACCESS);

        const { data: snapshot, error } = await supabase.rpc("copilot_planning_snapshot", { p_venue: venueId, p_week_start: weekStart });
        if (error) {
          if (error.message === "workspace_read_only") return fail("L'azienda è in sola lettura: non si possono preparare bozze.");
          throw new Error(error.message);
        }
        const snap = snapshot as PlanningSnapshot;
        if (snap.shifts.length === 0) {
          return ok({ proposalId: null, message: "In quella settimana non ci sono turni in bozza da riempire: prima vanno creati i turni." });
        }

        const { data: roles, error: rolesError } = await supabase.from("venue_roles").select("id, name").eq("venue_id", venueId);
        if (rolesError) throw new Error(rolesError.message);
        const roleNames = Object.fromEntries((roles ?? []).map((r: { id: string; name: string }) => [r.id, r.name]));

        const plan = planWeek(snap, { roleNames });
        if (plan.assignments.length === 0 && plan.uncovered.length === 0) {
          return ok({ proposalId: null, message: "I turni in bozza di quella settimana sono già tutti coperti." });
        }

        const payload = {
          assignments: plan.assignments.map((a) => ({
            shiftId: a.shiftId,
            venueMemberId: a.venueMemberId,
            roleId: a.roleId,
            reason: a.reason,
            warnings: a.warnings.map((w) => ({ rule: w.rule, message: w.message })),
          })),
          uncovered: plan.uncovered,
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
          covered: plan.assignments.length,
          uncoveredPositions: plan.uncovered.reduce((n, u) => n + u.missing, 0),
          warnings: plan.assignments.reduce((n, a) => n + a.warnings.length, 0),
          assignments: plan.assignments.slice(0, MAX_LISTED).map((a) => ({
            shift: shiftLabel(shiftById.get(a.shiftId)!),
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
          note: "È una bozza: i turni non cambiano finché un manager non la approva nella dashboard.",
        });
      }),
  );
}
