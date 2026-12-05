import { getManagedVenues, type VerifiedUser } from "@copilot/db";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { daysBetween, fail, isoDate, MAX_DAYS, NO_VENUE_ACCESS, ok, safely } from "./result.js";
import { registerStaffTools } from "./staff.js";

const SHIFT_NOT_FOUND = "Turno non trovato.";

// Solo i campi che servono al modello (dati minimi).
const SHIFT_FIELDS =
  "id, venue_id, date, start_time, end_time, title, status, published_at, positions_total, positions_filled";

interface ShiftRow {
  id: string;
  venue_id: string;
  date: string;
  start_time: string;
  end_time: string;
  title: string | null;
  status: string;
  published_at: string | null;
  positions_total: number | null;
  positions_filled: number | null;
}

// Il turno con fabbisogno e assegnati, come lo restituisce PostgREST.
interface ShiftDetailRow extends ShiftRow {
  requirements: {
    role_id: string;
    count: number;
    role: { name: string } | null;
  }[];
  assignments: {
    id: string;
    status: string;
    role_id: string | null;
    venue_member_id: string;
  }[];
}


function toShift(row: ShiftRow) {
  return {
    id: row.id,
    date: row.date,
    start: row.start_time,
    end: row.end_time,
    title: row.title,
    status: row.status,
    draft: row.published_at === null,
    positions: { total: row.positions_total, filled: row.positions_filled },
  };
}

export function buildServer(
  _user: VerifiedUser,
  supabase: SupabaseClient,
): McpServer {
  const server = new McpServer({ name: "klokshift", version: "0.1.0" });

  // Il perimetro: ogni tool lavora solo sulle sedi in cui l'utente ha «Turni».
  const venuesWithShifts = () => getManagedVenues(supabase, "shifts");

  server.registerTool(
    "list_venues",
    {
      description: "Le sedi di cui l'utente può gestire i turni.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    () =>
      safely(async () => {
        const venues = await venuesWithShifts();
        return ok({
          venues: venues.map(({ id, name, city }) => ({ id, name, city })),
        });
      }),
  );

  server.registerTool(
    "list_shifts",
    {
      description:
        "I turni di una sede in un periodo di al massimo 31 giorni, con posti e stato di bozza.",
      inputSchema: {
        venueId: z.uuid(),
        from: isoDate,
        to: isoDate,
        onlyDrafts: z.boolean().optional(),
      },
      annotations: { readOnlyHint: true },
    },
    ({ venueId, from, to, onlyDrafts }) =>
      safely(async () => {
        if (from > to) return fail("La data di inizio è dopo quella di fine.");
        if (daysBetween(from, to) > MAX_DAYS)
          return fail(`Chiedi al massimo ${MAX_DAYS} giorni alla volta.`);

        const venues = await venuesWithShifts();
        if (!venues.some((v) => v.id === venueId)) return fail(NO_VENUE_ACCESS);

        let query = supabase
          .from("shifts")
          .select(SHIFT_FIELDS)
          .eq("venue_id", venueId)
          .gte("date", from)
          .lte("date", to)
          .order("date")
          .order("start_time");
        if (onlyDrafts) query = query.is("published_at", null);

        const { data, error } = await query;
        if (error) throw new Error(error.message);
        return ok({ shifts: (data as ShiftRow[]).map(toShift) });
      }),
  );

  server.registerTool(
    "get_shift",
    {
      description:
        "Un turno con posti richiesti per ruolo e persone assegnate.",
      inputSchema: { shiftId: z.uuid() },
      annotations: { readOnlyHint: true },
    },
    ({ shiftId }) =>
      safely(async () => {
        const { data, error } = await supabase
          .from("shifts")
          .select(
            `${SHIFT_FIELDS}, requirements:shift_role_requirements(role_id, count, role:venue_roles(name)), assignments:shift_assignments(id, status, role_id, venue_member_id)`,
          )
          .eq("id", shiftId)
          .maybeSingle();
        if (error) throw new Error(error.message);
        const row = data as unknown as ShiftDetailRow | null;

        // Stessa risposta per "non esiste" e "non è tuo": così non si scopre cosa c'è nelle altre sedi.
        const venues = await venuesWithShifts();
        if (!row || !venues.some((v) => v.id === row.venue_id))
          return fail(SHIFT_NOT_FOUND);

        return ok({
          shift: {
            ...toShift(row),
            requirements: row.requirements.map((r) => ({
              roleId: r.role_id,
              role: r.role?.name ?? null,
              count: r.count,
            })),
            assignments: row.assignments.map((a) => ({
              id: a.id,
              status: a.status,
              roleId: a.role_id,
              venueMemberId: a.venue_member_id,
            })),
          },
        });
      }),
  );

  registerStaffTools(server, supabase);

  return server;
}
