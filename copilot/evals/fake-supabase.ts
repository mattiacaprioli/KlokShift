import { createUserClient } from "@copilot/db";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ABSENCES,
  buildShifts,
  CENTRO,
  CENTRO_CLOSED,
  HOURS,
  PEOPLE,
  SHIFT_TEMPLATES,
  uid,
  VENUES,
  WEEK_TEMPLATES,
  WS,
  type ShiftRow,
} from "./world.js";

// Un PostgREST in miniatura sopra il mondo di prova: filtri eq/neq/gte/lte/is/in,
// order, limit, e le RPC che il server MCP usa. Le scritture (le bozze) restano in
// memoria, così ogni caso può controllare cosa avrebbe salvato il Copilot.

export interface StoredProposal {
  id: string;
  venue_id: string;
  week_start: string;
  status: "pending" | "superseded";
  created_at: string;
  payload: { newShifts?: unknown[]; assignments: { shiftId?: string; shiftKey?: string; venueMemberId: string; roleId: string | null }[]; uncovered: unknown[] };
}

export interface FakeSupabase {
  supabase: SupabaseClient;
  shifts: ShiftRow[];
  proposals: StoredProposal[];
  /** Le bozze create durante il caso, dalla prima. */
  created: StoredProposal[];
}

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

type Row = Record<string, unknown>;

/** I filtri di PostgREST nella query string: ?venue_id=eq.x&date=gte.y&published_at=is.null */
function applyFilters(rows: Row[], params: URLSearchParams): Row[] {
  let out = rows;
  for (const [key, raw] of params) {
    if (["select", "order", "limit", "offset"].includes(key)) continue;
    const dot = raw.indexOf(".");
    const op = raw.slice(0, dot);
    const value = raw.slice(dot + 1);
    out = out.filter((row) => {
      const v = row[key];
      switch (op) {
        case "eq":
          return String(v) === value;
        case "neq":
          return String(v) !== value;
        case "gte":
          return String(v) >= value;
        case "lte":
          return String(v) <= value;
        case "is":
          return value === "null" ? v === null || v === undefined : String(v) === value;
        case "in": {
          const list = value.replace(/^\(|\)$/g, "").split(",").map((s) => s.replace(/^"|"$/g, ""));
          return list.includes(String(v));
        }
        default:
          throw new Error(`Filtro non gestito nel finto PostgREST: ${key}=${raw}`);
      }
    });
  }
  const order = params.get("order");
  if (order) {
    const keys = order.split(",").map((k) => k.split("."));
    out = [...out].sort((a, b) => {
      for (const [k, dir] of keys) {
        const cmp = String(a[k!] ?? "").localeCompare(String(b[k!] ?? ""));
        if (cmp !== 0) return dir === "desc" ? -cmp : cmp;
      }
      return 0;
    });
  }
  const limit = params.get("limit");
  return limit ? out.slice(0, Number(limit)) : out;
}

/** Come la RPC copilot_planning_snapshot: serve anche alle eval per ricontrollare le bozze. */
export function snapshot(shifts: ShiftRow[], venueId: string, weekStart: string) {
  const to = addDays(weekStart, 6);
  const venue = VENUES.find((v) => v.id === venueId)!;
  const people = PEOPLE.filter((p) => p.venue === venueId);
  const inWeek = (s: ShiftRow) => s.date >= weekStart && s.date <= to;
  const instants = (s: ShiftRow) => ({ startsAt: `${s.date}T${s.start_time}`, endsAt: `${s.date}T${s.end_time}` });
  return {
    venue: { id: venueId, workspaceId: WS, name: venue.name, rules: { minRestMinutes: 0, maxDailyMinutes: 0, maxWeeklyMinutes: 0 } },
    week: { from: weekStart, to },
    closedDates: venueId === CENTRO ? CENTRO_CLOSED.filter((d) => d >= weekStart && d <= to) : [],
    people: people.map((p) => ({
      venueMemberId: p.vm,
      memberId: p.member,
      name: p.name,
      employmentType: "fisso",
      roleIds: p.roles,
      contract: p.contract ?? null,
    })),
    // Da riempire: i turni in bozza della sede in quella settimana.
    shifts: shifts
      .filter((s) => s.venue_id === venueId && inWeek(s) && s.published_at === null)
      .map((s) => ({
        id: s.id,
        title: s.title,
        date: s.date,
        ...instants(s),
        positionsTotal: s.positions_total,
        requirements: s.requirements.map((r) => ({ roleId: r.role_id, count: r.count })),
        assignments: s.assignments,
      })),
    // Gli altri impegni delle persone (turni già pubblicati), in tutte le sedi.
    commitments: shifts
      .filter((s) => s.published_at !== null && s.date >= addDays(weekStart, -1) && s.date <= addDays(to, 1))
      .flatMap((s) =>
        s.assignments.map((a) => ({
          memberId: PEOPLE.find((p) => p.vm === a.venueMemberId)!.member,
          shiftId: s.id,
          venueId: s.venue_id,
          ...instants(s),
          draft: false,
        })),
      ),
    absences: ABSENCES.filter((a) => a.end_date >= weekStart && a.start_date <= to).map((a) => ({
      memberId: a.member_id,
      startDate: a.start_date,
      endDate: a.end_date,
      startTime: a.start_time,
      endTime: a.end_time,
      status: a.status,
    })),
  };
}

export function createFakeSupabase(seedProposals: Omit<StoredProposal, "created_at">[] = []): FakeSupabase {
  const shifts = buildShifts();
  const proposals: StoredProposal[] = seedProposals.map((p) => ({ ...p, created_at: "2026-12-15T10:00:00Z" }));
  const created: StoredProposal[] = [];
  let seq = 0;

  const tables: Record<string, () => Row[]> = {
    shifts: () => shifts as unknown as Row[],
    venue_roles: () =>
      [
        { id: uid(20), name: "Sala", venue_id: VENUES[0]!.id, archived_at: null },
        { id: uid(21), name: "Cucina", venue_id: VENUES[0]!.id, archived_at: null },
        { id: uid(22), name: "Bar", venue_id: VENUES[0]!.id, archived_at: null },
        { id: uid(23), name: "Sala", venue_id: VENUES[1]!.id, archived_at: null },
      ] as Row[],
    venue_members: () =>
      PEOPLE.map((p) => ({
        id: p.vm,
        venue_id: p.venue,
        left_at: null,
        employment_type: "fisso",
        member: { id: p.member, display_name: p.name, status: "active" },
        roles: p.roles.map((r) => ({ role: tables.venue_roles!().find((x) => x.id === r) })),
      })),
    member_hr: () =>
      PEOPLE.filter((p) => p.contract).map((p) => ({ member_id: p.member, contract_hours: p.contract!.hours, contract_period: p.contract!.period })),
    shift_templates: () => SHIFT_TEMPLATES as unknown as Row[],
    week_templates: () => WEEK_TEMPLATES as unknown as Row[],
    ai_proposals: () => proposals as unknown as Row[],
  };

  const rpc: Record<string, (body: Record<string, unknown>) => unknown> = {
    get_my_context: () => ({
      user_id: "user-eval",
      memberships: [{ workspace_id: WS, authority: "owner", status: "active", venues: VENUES }],
    }),
    get_absence_availability: (b) => ABSENCES.filter((a) => a.end_date >= String(b.p_from) && a.start_date <= String(b.p_to)),
    // Le ore del mondo sono di dicembre: per altri periodi (es. novembre) non c'è niente.
    get_workspace_hours_summary: (b) => (String(b.p_to) > "2026-12-01" && String(b.p_from) < "2027-01-01" ? HOURS : []),
    copilot_planning_snapshot: (b) => snapshot(shifts, String(b.p_venue), String(b.p_week_start)),
    create_copilot_proposal: (b) => {
      for (const p of proposals) {
        if (p.venue_id === b.p_venue && p.week_start === b.p_week_start && p.status === "pending") p.status = "superseded";
      }
      const proposal: StoredProposal = {
        id: uid(9000 + ++seq),
        venue_id: String(b.p_venue),
        week_start: String(b.p_week_start),
        status: "pending",
        created_at: `2026-12-16T10:${String(seq).padStart(2, "0")}:00Z`,
        payload: b.p_payload as StoredProposal["payload"],
      };
      proposals.push(proposal);
      created.push(proposal);
      return proposal.id;
    },
  };

  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const path = url.pathname.replace(/^\/rest\/v1\//, "");
    if (path.startsWith("rpc/")) {
      const fn = rpc[path.slice(4)];
      if (!fn) return json({ message: `RPC non presente nel mondo di prova: ${path}` }, 404);
      return json(fn(init?.body ? JSON.parse(String(init.body)) : {}));
    }
    const table = tables[path];
    if (!table) return json({ message: `Tabella non presente nel mondo di prova: ${path}` }, 404);
    const rows = applyFilters(table(), url.searchParams);
    // find_replacements legge le assegnazioni come PostgREST: assignments:shift_assignments(id, venue_member_id, role_id, status).
    if (path === "shifts" && url.searchParams.get("select")?.includes("assignments:shift_assignments")) {
      return json(
        rows.map((r) => ({
          ...r,
          assignments: (r.assignments as ShiftRow["assignments"]).map((a) => ({ id: a.id, venue_member_id: a.venueMemberId, role_id: a.roleId, status: a.status })),
        })),
      );
    }
    return json(rows);
  };

  const supabase = createUserClient({ url: "https://eval.supabase.co", publishableKey: "pk", fetch: fetch as typeof globalThis.fetch }, "eval");
  return { supabase, shifts, proposals, created };
}
