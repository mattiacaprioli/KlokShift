import { getManagedVenues } from "@copilot/db";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { daysBetween, fail, isoDate, MAX_DAYS, NO_VENUE_ACCESS, ok, safely } from "./result.js";

// Team, assenze e ore. Ogni tool ha il suo permesso, come nell'app:
// «Turni» per vedere il team e le assenze (senza il tipo), «Ore» per le ore lavorate.

interface StaffRow {
  id: string;
  employment_type: string;
  member: { id: string; display_name: string; status: string } | null;
  roles: { role: { id: string; name: string; archived_at: string | null } | null }[];
}

interface HrRow {
  member_id: string;
  contract_hours: number | null;
  contract_period: string | null;
}

interface AbsenceRow {
  id: string;
  member_id: string;
  start_date: string;
  end_date: string;
  start_time: string | null;
  end_time: string | null;
  status: string;
}

interface HoursRow {
  member_id: string;
  member_name: string;
  venue_id: string;
  shifts_count: number;
  hours: number;
  approved_hours: number;
  to_review_count: number;
}

/** Le persone attive di una sede, con i ruoli. Da qui partono anche le assenze. */
async function readStaff(supabase: SupabaseClient, venueId: string) {
  const { data, error } = await supabase
    .from("venue_members")
    .select("id, employment_type, member:workspace_members(id, display_name, status), roles:venue_member_roles(role:venue_roles(id, name, archived_at))")
    .eq("venue_id", venueId)
    .is("left_at", null);
  if (error) throw new Error(error.message);

  return (data as unknown as StaffRow[])
    .filter((row) => row.member?.status === "active")
    .map((row) => ({
      venueMemberId: row.id,
      memberId: row.member!.id,
      name: row.member!.display_name,
      employment: row.employment_type,
      roles: row.roles.flatMap((r) => (r.role && !r.role.archived_at ? [{ id: r.role.id, name: r.role.name }] : [])),
    }));
}

/** Giorno dopo `date` (le RPC delle ore vogliono la fine esclusa). */
function nextDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

export function registerStaffTools(server: McpServer, supabase: SupabaseClient): void {
  server.registerTool(
    "list_staff",
    {
      description: "Le persone attive di una sede, con i ruoli. Le ore da contratto solo a chi ha il permesso «Team».",
      inputSchema: { venueId: z.uuid() },
      annotations: { readOnlyHint: true },
    },
    ({ venueId }) =>
      safely(async () => {
        const withShifts = await getManagedVenues(supabase, "shifts");
        if (!withShifts.some((v) => v.id === venueId)) return fail(NO_VENUE_ACCESS);

        const staff = await readStaff(supabase, venueId);

        // Le ore da contratto sono dati di «Team»: senza quel permesso non si chiedono nemmeno.
        const withTeam = await getManagedVenues(supabase, "staff");
        let contracts = new Map<string, HrRow>();
        if (withTeam.some((v) => v.id === venueId) && staff.length > 0) {
          const { data, error } = await supabase
            .from("member_hr")
            .select("member_id, contract_hours, contract_period")
            .in("member_id", staff.map((p) => p.memberId));
          if (error) throw new Error(error.message);
          contracts = new Map((data as HrRow[]).map((row) => [row.member_id, row]));
        }

        return ok({
          staff: staff.map((p) => {
            const hr = contracts.get(p.memberId);
            return hr ? { ...p, contract: { hours: hr.contract_hours, period: hr.contract_period } } : p;
          }),
        });
      }),
  );

  server.registerTool(
    "list_absences",
    {
      description: "Chi della sede è assente in un periodo (massimo 31 giorni): date, orari e stato, mai il tipo di assenza.",
      inputSchema: { venueId: z.uuid(), from: isoDate, to: isoDate },
      annotations: { readOnlyHint: true },
    },
    ({ venueId, from, to }) =>
      safely(async () => {
        if (from > to) return fail("La data di inizio è dopo quella di fine.");
        if (daysBetween(from, to) > MAX_DAYS) return fail(`Chiedi al massimo ${MAX_DAYS} giorni alla volta.`);

        const venues = await getManagedVenues(supabase, "shifts");
        if (!venues.some((v) => v.id === venueId)) return fail(NO_VENUE_ACCESS);

        // get_absence_availability è la RPC che l'app usa nel planning: niente tipo (ferie,
        // permesso, malattia), quindi nessun dato sanitario arriva al modello.
        const [staff, absences] = await Promise.all([
          readStaff(supabase, venueId),
          supabase.rpc("get_absence_availability", { p_from: from, p_to: to }),
        ]);
        if (absences.error) throw new Error(absences.error.message);

        const names = new Map(staff.map((p) => [p.memberId, p.name]));
        return ok({
          absences: (absences.data as AbsenceRow[])
            .filter((a) => names.has(a.member_id))
            .map((a) => ({
              memberId: a.member_id,
              name: names.get(a.member_id),
              from: a.start_date,
              to: a.end_date,
              fromTime: a.start_time,
              toTime: a.end_time,
              status: a.status,
            })),
        });
      }),
  );

  server.registerTool(
    "get_worked_hours",
    {
      description: "Le ore lavorate da ogni persona di una sede in un periodo (massimo 31 giorni), come nella schermata Ore. Serve il permesso «Ore».",
      inputSchema: { venueId: z.uuid(), from: isoDate, to: isoDate },
      annotations: { readOnlyHint: true },
    },
    ({ venueId, from, to }) =>
      safely(async () => {
        if (from > to) return fail("La data di inizio è dopo quella di fine.");
        if (daysBetween(from, to) > MAX_DAYS) return fail(`Chiedi al massimo ${MAX_DAYS} giorni alla volta.`);

        const venue = (await getManagedVenues(supabase, "hours")).find((v) => v.id === venueId);
        if (!venue) return fail("Per le ore lavorate serve il permesso «Ore» su questa sede.");

        // Stessa RPC della schermata Ore: stessi numeri dell'app, calcolati dal database.
        const { data, error } = await supabase.rpc("get_workspace_hours_summary", {
          p_workspace: venue.workspaceId,
          p_from: from,
          p_to: nextDay(to),
        });
        if (error) throw new Error(error.message);

        return ok({
          from,
          to,
          people: (data as HoursRow[])
            .filter((row) => row.venue_id === venueId)
            .map((row) => ({
              memberId: row.member_id,
              name: row.member_name,
              shifts: row.shifts_count,
              hours: row.hours,
              approvedHours: row.approved_hours,
              toReview: row.to_review_count,
            })),
        });
      }),
  );
}
