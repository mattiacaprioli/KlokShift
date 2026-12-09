import type {
  ProposalStatus,
  ProposalWarning,
  ProposalShift,
  ProposalAssignment,
  ProposalUncovered,
  ProposalSummary,
  ProposalView,
  ProposalConflict,
  ApproveResult,
} from "@copilot/contracts";
import type { SupabaseClient } from "@supabase/supabase-js";

// Le bozze dei turni del Copilot (migrations copilot_proposals e copilot_proposal_apply).
// Lettura dalla tabella con la RLS, decisioni solo con le RPC: approva o rifiuta il
// database, che ricontrolla le regole sui dati di quel momento (ADR-0005).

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

export interface ProposalListOptions {
  venueId?: string;
  status?: ProposalStatus | "decided";
  /** Il lunedì della settimana, "AAAA-MM-GG". */
  weekStart?: string;
  /** Dove riprendere: il `nextCursor` della pagina prima. */
  cursor?: string;
  limit?: number;
}

export interface ProposalPage {
  proposals: ProposalSummary[];
  /** null se non ce ne sono altre. */
  nextCursor: string | null;
}

/** La posizione nell'elenco: data di creazione e id (a parità di data decide l'id). */
const encodeCursor = (row: { created_at: string; id: string }) => Buffer.from(`${row.created_at}|${row.id}`).toString("base64url");

function decodeCursor(cursor: string): { createdAt: string; id: string } {
  const [createdAt, id] = Buffer.from(cursor, "base64url").toString("utf8").split("|");
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!createdAt || !id || !uuid.test(id) || Number.isNaN(Date.parse(createdAt))) {
    throw new ProposalError("proposal_invalid");
  }
  return { createdAt, id };
}

export interface ProposalStore {
  /**
   * Le bozze dalla più nuova, a pagine. Senza sede: tutte quelle che puoi vedere (la RLS
   * tiene solo le sedi dove prepari i turni). `decided` = tutto tranne «da decidere».
   */
  list(options?: ProposalListOptions): Promise<ProposalPage>;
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

/** Un turno esistente (`shiftId`) o uno che la bozza crea (`shiftKey`, M3b). */
interface ShiftRef {
  shiftId?: string;
  shiftKey?: string;
}

interface PayloadNewShift {
  key: string;
  date: string;
  title: string;
  startTime: string;
  endTime: string;
}

interface PayloadAssignment extends ShiftRef {
  venueMemberId: string;
  roleId: string | null;
  reason?: string;
  warnings?: ProposalWarning[];
}

interface PayloadUncovered extends ShiftRef {
  roleId: string | null;
  missing: number;
  reason?: string;
}

interface Payload {
  newShifts?: PayloadNewShift[];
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
  /** Le assegnazioni scritte all'approvazione (`index` dalla M3b). */
  applied: { index?: number; shiftId: string; venueMemberId: string }[] | null;
  /** I turni nati all'approvazione: chiave → id. */
  created_shifts: Record<string, string> | null;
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
    newShifts: row.payload.newShifts?.length ?? 0,
  };
}

/** "18:00:00" → "18:00" */
const hhmm = (time: string) => time.slice(0, 5);

export function createProposalStore(supabase: SupabaseClient): ProposalStore {
  /** Orari, nomi e ruoli di oggi, non di quando è nata la bozza: si decide sui dati veri. */
  async function labels(venueId: string, payload: Payload, created: Record<string, string>) {
    // Un turno nuovo già nato si legge dal database (può essere stato cambiato); prima, dalla bozza.
    const idOf = (r: ShiftRef) => r.shiftId ?? (r.shiftKey ? created[r.shiftKey] : undefined);
    const refs = [...payload.assignments, ...payload.uncovered];
    const shiftIds = [...new Set(refs.map(idOf).filter((id): id is string => !!id))];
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
    const fromPayload = new Map(
      (payload.newShifts ?? []).map((n) => [n.key, { date: n.date, startTime: n.startTime, endTime: n.endTime, title: n.title }]),
    );
    return {
      /** Id del turno se esiste, altrimenti «new:chiave»: basta a raggruppare le righe. */
      shiftIdOf: (r: ShiftRef) => idOf(r) ?? `new:${r.shiftKey}`,
      shift: (r: ShiftRef) => {
        const id = idOf(r);
        return (id ? shiftById.get(id) : undefined) ?? (r.shiftKey ? fromPayload.get(r.shiftKey) : undefined) ?? null;
      },
      person: (id: string) => nameById.get(id) ?? null,
      role: (id: string | null) => (id ? (roleById.get(id) ?? null) : null),
    };
  }

  return {
    async list({ venueId, status, weekStart, cursor, limit = 20 } = {}) {
      let query = supabase
        .from("ai_proposals")
        .select(SUMMARY_FIELDS)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(limit + 1); // una in più: dice se c'è un'altra pagina
      if (venueId) query = query.eq("venue_id", venueId);
      if (status === "decided") query = query.neq("status", "pending");
      else if (status) query = query.eq("status", status);
      if (weekStart) query = query.eq("week_start", weekStart);
      if (cursor) {
        const at = decodeCursor(cursor);
        query = query.or(`created_at.lt.${at.createdAt},and(created_at.eq.${at.createdAt},id.lt.${at.id})`);
      }
      const { data, error } = await query.returns<ProposalRow[]>();
      if (error) fail(error);
      const rows = data ?? [];
      const page = rows.slice(0, limit);
      return {
        proposals: page.map(toSummary),
        nextCursor: rows.length > limit ? encodeCursor(page.at(-1)!) : null,
      };
    },

    async get(id) {
      const { data, error } = await supabase
        .from("ai_proposals")
        .select(`${SUMMARY_FIELDS}, conversation_id, decision_note, applied, created_shifts`)
        .eq("id", id)
        .maybeSingle<ProposalDetailRow>();
      if (error) fail(error);
      if (!data) return null;

      const created = data.created_shifts ?? {};
      const l = await labels(data.venue_id, data.payload, created);
      const decided = data.status === "approved" || data.status === "partially_approved";
      // Dalla M3b ogni scrittura dice la sua riga; prima si riconosceva da turno e persona.
      const applied = data.applied ?? [];
      const byIndex = new Set(applied.flatMap((a) => (a.index === undefined ? [] : [a.index])));
      const byPair = new Set(applied.map((a) => `${a.shiftId}|${a.venueMemberId}`));
      const wasApplied = (a: PayloadAssignment, index: number) =>
        byIndex.has(index) || (!!a.shiftId && byPair.has(`${a.shiftId}|${a.venueMemberId}`));
      return {
        ...toSummary(data),
        conversationId: data.conversation_id,
        decisionNote: data.decision_note,
        assignments: data.payload.assignments.map((a, index) => ({
          index,
          shiftId: l.shiftIdOf(a),
          shift: l.shift(a),
          newShift: !!a.shiftKey,
          venueMemberId: a.venueMemberId,
          person: l.person(a.venueMemberId),
          roleId: a.roleId,
          role: l.role(a.roleId),
          reason: a.reason ?? "",
          warnings: a.warnings ?? [],
          applied: decided ? wasApplied(a, index) : null,
        })),
        uncovered: data.payload.uncovered.map((u) => ({
          shiftId: l.shiftIdOf(u),
          shift: l.shift(u),
          newShift: !!u.shiftKey,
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
