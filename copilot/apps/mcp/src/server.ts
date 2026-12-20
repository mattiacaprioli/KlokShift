import { getManagedVenues, type VerifiedUser } from "@copilot/db";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { checkPeriod, fail, isoDate, MAX_DAYS, NO_VENUE_ACCESS, ok, safely } from "./result.js";
import { registerProposalTools } from "./proposals.js";
import { registerReplacementTools } from "./replacements.js";
import { registerStaffTools } from "./staff.js";
import { traceTools } from "./tracing.js";

const SHIFT_NOT_FOUND = "Turno non trovato.";

// Solo i campi che servono al modello (dati minimi).
const SHIFT_FIELDS =
  "id, venue_id, date, start_time, end_time, title, status, published_at, positions_total, positions_filled";

// Chi lavora: nome e ruolo di ogni persona assegnata. È la domanda più frequente, quindi
// la risposta sta già nell'elenco dei turni: il modello non deve incrociare tre strumenti.
// Solo nome e ruolo (specifica §7): mai email, telefono o altri dati personali.
const PEOPLE_FIELDS =
  "people:shift_assignments(status, role:venue_roles(name), venue_member:venue_members(member:workspace_members(display_name)))";

interface PersonRow {
  status: string;
  role: { name: string } | null;
  venue_member: { member: { display_name: string | null } | null } | null;
}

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
  people?: PersonRow[];
}

// Il turno con fabbisogno e assegnati, come lo restituisce PostgREST.
interface ShiftDetailRow extends ShiftRow {
  requirements: {
    role_id: string;
    count: number;
    role: { name: string } | null;
  }[];
}


const DAY_LABEL = new Intl.DateTimeFormat("it-IT", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

function toShift(row: ShiftRow) {
  return {
    id: row.id,
    date: row.date,
    // Il giorno già scritto («lunedì 21 dicembre»): un modello piccolo lo copia invece di
    // calcolarlo, e il calcolo era dove sbagliava (24–27 dicembre al posto di 21–26).
    day: DAY_LABEL.format(new Date(`${row.date}T00:00:00Z`)),
    start: row.start_time,
    end: row.end_time,
    title: row.title,
    status: row.status,
    draft: row.published_at === null,
    positions: { total: row.positions_total, filled: row.positions_filled },
    people: (row.people ?? []).map((p) => ({
      name: p.venue_member?.member?.display_name ?? null,
      role: p.role?.name ?? null,
      status: p.status,
    })),
  };
}

export function buildServer(
  _user: VerifiedUser,
  supabase: SupabaseClient,
): McpServer {
  // Ogni strumento registrato qui sotto ha il suo span nelle tracce.
  const server = traceTools(new McpServer({ name: "klokshift", version: "0.1.0" }));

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
        `I turni di una sede in un periodo di al massimo ${MAX_DAYS.shifts} giorni: orari, persone assegnate (nome e ruolo), posti e stato di bozza. Per sapere chi lavora basta questo.`,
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
        const invalid = checkPeriod(from, to, MAX_DAYS.shifts);
        if (invalid) return invalid;

        const venues = await venuesWithShifts();
        if (!venues.some((v) => v.id === venueId)) return fail(NO_VENUE_ACCESS);

        let query = supabase
          .from("shifts")
          .select(`${SHIFT_FIELDS}, ${PEOPLE_FIELDS}`)
          .eq("venue_id", venueId)
          .gte("date", from)
          .lte("date", to)
          .order("date")
          .order("start_time");
        if (onlyDrafts) query = query.is("published_at", null);

        const { data, error } = await query;
        if (error) throw new Error(error.message);
        return ok({ shifts: (data as unknown as ShiftRow[]).map(toShift) });
      }),
  );

  server.registerTool(
    "get_shift",
    {
      description:
        "Un turno con posti richiesti per ruolo e persone assegnate (nome e ruolo).",
      inputSchema: { shiftId: z.uuid() },
      annotations: { readOnlyHint: true },
    },
    ({ shiftId }) =>
      safely(async () => {
        const { data, error } = await supabase
          .from("shifts")
          .select(
            `${SHIFT_FIELDS}, ${PEOPLE_FIELDS}, requirements:shift_role_requirements(role_id, count, role:venue_roles(name))`,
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
          },
        });
      }),
  );

  registerStaffTools(server, supabase);
  registerProposalTools(server, supabase);
  registerReplacementTools(server, supabase);

  return server;
}
