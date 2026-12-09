import type { SupabaseClient } from "@supabase/supabase-js";

// Le bozze dei turni del Copilot (migrations copilot_proposals e copilot_proposal_apply).
// Lettura dalla tabella con la RLS, decisioni solo con le RPC: approva o rifiuta il
// database, che ricontrolla le regole sui dati di quel momento (ADR-0005).

export type ProposalStatus = "pending" | "approved" | "partially_approved" | "rejected" | "superseded" | "expired";

export interface ProposalWarning {
  rule: string;
  message: string;
}

/** Il turno come lo vede il manager. null se nel frattempo è stato cancellato. */
export interface ProposalShift {
  date: string;
  startTime: string;
  endTime: string;
  title: string;
}

export interface ProposalAssignment {
  /** Posizione nella bozza (0-based): è quella che si passa per approvare solo una parte. */
  index: number;
  shiftId: string;
  shift: ProposalShift | null;
  venueMemberId: string;
  person: string | null;
  roleId: string | null;
  role: string | null;
  reason: string;
  warnings: ProposalWarning[];
}

export interface ProposalUncovered {
  shiftId: string;
  shift: ProposalShift | null;
  roleId: string | null;
  role: string | null;
  missing: number;
  reason: string;
}

export interface ProposalSummary {
  id: string;
  venueId: string;
  weekStart: string;
  version: number;
  status: ProposalStatus;
  source: "chat" | "routine";
  createdAt: string;
  decidedAt: string | null;
  covered: number;
  uncoveredPositions: number;
  warnings: number;
}

export interface ProposalView extends ProposalSummary {
  conversationId: string | null;
  decisionNote: string | null;
  assignments: ProposalAssignment[];
  uncovered: ProposalUncovered[];
}

/** Un'assegnazione che non passa più le regole, al momento dell'approvazione. */
export interface ProposalConflict {
  rule: string;
  message: string;
  shiftId: string;
  venueMemberId: string;
}

export interface ApproveResult {
  status: "approved" | "partially_approved" | "expired";
  applied: { shiftId: string; venueMemberId: string; assignmentId: string }[];
}

export type ProposalErrorCode =
  | "not_allowed"
  | "workspace_read_only"
  | "proposal_not_pending"
  | "proposal_invalid"
  | "proposal_conflicts";

/** Il database ha detto no. Con `proposal_conflicts` c'è anche l'elenco dei conflitti. */
export class ProposalError extends Error {
  constructor(
    readonly code: ProposalErrorCode,
    readonly conflicts: ProposalConflict[] = [],
  ) {
    super(code);
    this.name = "ProposalError";
  }
}

export interface ProposalStore {
  /** Le bozze recenti di una sede, dalla più nuova. */
  list(venueId: string, options?: { status?: ProposalStatus; limit?: number }): Promise<ProposalSummary[]>;
  /** null se non esiste o non la puoi vedere: per chi chiede è lo stesso. */
  get(id: string): Promise<ProposalView | null>;
  /** Tutta (indexes assente) o solo alcune assegnazioni. Tutto o niente: con un conflitto non scrive nulla. */
  approve(id: string, indexes?: number[]): Promise<ApproveResult>;
  reject(id: string, note?: string): Promise<void>;
}

const KNOWN_ERRORS = new Set<string>(["not_allowed", "workspace_read_only", "proposal_not_pending", "proposal_invalid"]);

function parseConflicts(details: string | null | undefined): ProposalConflict[] {
  try {
    const parsed: unknown = JSON.parse(details ?? "[]");
    return Array.isArray(parsed) ? (parsed as ProposalConflict[]) : [];
  } catch {
    return [];
  }
}

function fail(error: { message: string; details?: string | null }): never {
  if (error.message === "proposal_conflicts") throw new ProposalError("proposal_conflicts", parseConflicts(error.details));
  if (KNOWN_ERRORS.has(error.message)) throw new ProposalError(error.message as ProposalErrorCode);
  throw new Error(`Supabase: ${error.message}`);
}

interface PayloadAssignment {
  shiftId: string;
  venueMemberId: string;
  roleId: string | null;
  reason?: string;
  warnings?: ProposalWarning[];
}

interface PayloadUncovered {
  shiftId: string;
  roleId: string | null;
  missing: number;
  reason?: string;
}

interface Payload {
  assignments: PayloadAssignment[];
  uncovered: PayloadUncovered[];
}

interface ProposalRow {
  id: string;
  venue_id: string;
  week_start: string;
  version: number;
  status: ProposalStatus;
  source: "chat" | "routine";
  created_at: string;
  decided_at: string | null;
  payload: Payload;
}

interface ProposalDetailRow extends ProposalRow {
  conversation_id: string | null;
  decision_note: string | null;
}

const SUMMARY_FIELDS = "id, venue_id, week_start, version, status, source, created_at, decided_at, payload";

function toSummary(row: ProposalRow): ProposalSummary {
  const assignments = row.payload.assignments ?? [];
  return {
    id: row.id,
    venueId: row.venue_id,
    weekStart: row.week_start,
    version: row.version,
    status: row.status,
    source: row.source,
    createdAt: row.created_at,
    decidedAt: row.decided_at,
    covered: assignments.length,
    uncoveredPositions: (row.payload.uncovered ?? []).reduce((n, u) => n + u.missing, 0),
    warnings: assignments.reduce((n, a) => n + (a.warnings?.length ?? 0), 0),
  };
}

/** "18:00:00" → "18:00" */
const hhmm = (time: string) => time.slice(0, 5);

export function createProposalStore(supabase: SupabaseClient): ProposalStore {
  /** Orari, nomi e ruoli di oggi, non di quando è nata la bozza: si decide sui dati veri. */
  async function labels(venueId: string, payload: Payload) {
    const shiftIds = [...new Set([...payload.assignments, ...payload.uncovered].map((a) => a.shiftId))];
    const memberIds = [...new Set(payload.assignments.map((a) => a.venueMemberId))];
    const [shifts, members, roles] = await Promise.all([
      shiftIds.length
        ? supabase.from("shifts").select("id, date, start_time, end_time, title").in("id", shiftIds)
        : { data: [], error: null },
      memberIds.length
        ? supabase.from("venue_members").select("id, member:workspace_members(display_name)").in("id", memberIds)
        : { data: [], error: null },
      supabase.from("venue_roles").select("id, name").eq("venue_id", venueId),
    ]);
    for (const result of [shifts, members, roles]) if (result.error) fail(result.error);

    type ShiftRow = { id: string; date: string; start_time: string; end_time: string; title: string };
    type MemberRow = { id: string; member: { display_name: string } | null };
    const shiftById = new Map(
      ((shifts.data ?? []) as ShiftRow[]).map((s) => [
        s.id,
        { date: s.date, startTime: hhmm(s.start_time), endTime: hhmm(s.end_time), title: s.title },
      ]),
    );
    const nameById = new Map(((members.data ?? []) as unknown as MemberRow[]).map((m) => [m.id, m.member?.display_name ?? null]));
    const roleById = new Map(((roles.data ?? []) as { id: string; name: string }[]).map((r) => [r.id, r.name]));
    return {
      shift: (id: string) => shiftById.get(id) ?? null,
      person: (id: string) => nameById.get(id) ?? null,
      role: (id: string | null) => (id ? (roleById.get(id) ?? null) : null),
    };
  }

  return {
    async list(venueId, options = {}) {
      let query = supabase
        .from("ai_proposals")
        .select(SUMMARY_FIELDS)
        .eq("venue_id", venueId)
        .order("created_at", { ascending: false })
        .limit(options.limit ?? 20);
      if (options.status) query = query.eq("status", options.status);
      const { data, error } = await query.returns<ProposalRow[]>();
      if (error) fail(error);
      return (data ?? []).map(toSummary);
    },

    async get(id) {
      const { data, error } = await supabase
        .from("ai_proposals")
        .select(`${SUMMARY_FIELDS}, conversation_id, decision_note`)
        .eq("id", id)
        .maybeSingle<ProposalDetailRow>();
      if (error) fail(error);
      if (!data) return null;

      const l = await labels(data.venue_id, data.payload);
      return {
        ...toSummary(data),
        conversationId: data.conversation_id,
        decisionNote: data.decision_note,
        assignments: data.payload.assignments.map((a, index) => ({
          index,
          shiftId: a.shiftId,
          shift: l.shift(a.shiftId),
          venueMemberId: a.venueMemberId,
          person: l.person(a.venueMemberId),
          roleId: a.roleId,
          role: l.role(a.roleId),
          reason: a.reason ?? "",
          warnings: a.warnings ?? [],
        })),
        uncovered: data.payload.uncovered.map((u) => ({
          shiftId: u.shiftId,
          shift: l.shift(u.shiftId),
          roleId: u.roleId,
          role: l.role(u.roleId),
          missing: u.missing,
          reason: u.reason ?? "",
        })),
      };
    },

    async approve(id, indexes) {
      const { data, error } = await supabase.rpc("apply_copilot_proposal", {
        p_proposal: id,
        ...(indexes ? { p_indexes: indexes } : {}),
      });
      if (error) fail(error);
      return data as ApproveResult;
    },

    async reject(id, note) {
      const { error } = await supabase.rpc("reject_copilot_proposal", {
        p_proposal: id,
        ...(note ? { p_note: note } : {}),
      });
      if (error) fail(error);
    },
  };
}
