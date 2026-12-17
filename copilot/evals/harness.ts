import type { SseEvent } from "@copilot/contracts";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { loadMcpTools } from "@langchain/mcp-adapters";
// Il client MCP che usa l'adapter di LangChain (v2), collegato in memoria al server vero.
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { blockingOnly, planningShiftOf, validateProposal, type NewShift, type PlanningSnapshot } from "@copilot/planner";
import { streamCopilotReply, type HistoryMessage } from "../apps/api/src/agent/stream.js";
import { buildServer } from "../apps/mcp/src/server.js";
import { createFakeSupabase, snapshot, type FakeSupabase, type StoredProposal } from "./fake-supabase.js";
import { CENTRO, NOW } from "./world.js";

// Come gira un caso: la domanda passa da streamCopilotReply (lo stesso codice della chat:
// prompt, middleware, risposta scritta dal codice per le bozze), gli strumenti sono quelli
// veri del server MCP, collegati in memoria, e il database è il mondo di prova.

export interface ToolCall {
  tool: string;
  args: Record<string, unknown>;
  ok: boolean;
}

export interface RunResult {
  text: string;
  errors: string[];
  tools: ToolCall[];
  created: StoredProposal[];
  fake: FakeSupabase;
  durationMs: number;
}

export interface Check {
  label: string;
  test(result: RunResult): boolean;
}

export interface EvalCase {
  id: string;
  question: string;
  /** La sede della conversazione: Centro, se non detto. */
  venueId?: string;
  history?: HistoryMessage[];
  seedProposals?: Omit<StoredProposal, "created_at">[];
  checks: Check[];
}

async function openTools(fake: FakeSupabase) {
  const server = buildServer({ userId: "user-eval", token: "eval" }, fake.supabase);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "eval", version: "1.0.0" });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  // Stessi nomi della chat vera: klokshift_list_shifts, …
  const tools = await loadMcpTools("klokshift", client, { prefixToolNameWithServerName: true });
  return { tools, close: () => client.close() };
}

export async function runCase(model: BaseChatModel, c: EvalCase): Promise<RunResult> {
  const fake = createFakeSupabase(c.seedProposals);
  const tools: ToolCall[] = [];
  const events: SseEvent[] = [];
  const started = performance.now();
  for await (const event of streamCopilotReply(
    {
      conversationId: `eval-${c.id}`,
      venueId: c.venueId ?? CENTRO,
      history: c.history ?? [],
      text: c.question,
      token: "eval",
      signal: new AbortController().signal,
    },
    {
      model,
      now: () => NOW,
      openTools: () => openTools(fake),
      logToolCall: (e) => tools.push({ tool: e.tool.replace(/^klokshift_/, ""), args: (e.args ?? {}) as Record<string, unknown>, ok: e.ok }),
    },
  )) {
    events.push(event);
  }
  return {
    text: events.flatMap((e) => (e.type === "token" ? [e.text] : [])).join(""),
    errors: events.flatMap((e) => (e.type === "error" ? [e.message] : [])),
    tools,
    created: fake.created,
    fake,
    durationMs: Math.round(performance.now() - started),
  };
}

// ---------------------------------------------------------------------------
// I controlli: piccoli, leggibili, ognuno con un'etichetta che dice cosa si aspetta.
// ---------------------------------------------------------------------------

/** Minuscole, senza accenti, spazi semplici: «Lunedì 21» e «lunedi 21» sono uguali. */
export const normalize = (text: string) =>
  text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");

/** Lo strumento è stato chiamato (senza errore), con argomenti che soddisfano `args`. */
export function called(tool: string, args: (a: Record<string, unknown>) => boolean = () => true, label?: string): Check {
  return { label: label ?? `chiama ${tool}`, test: (r) => r.tools.some((t) => t.tool === tool && t.ok && args(t.args)) };
}

/** list_shifts / list_absences / get_worked_hours con un periodo che contiene quei giorni. */
export function covers(tool: string, ...days: string[]): Check {
  return called(
    tool,
    (a) => days.every((d) => String(a.from) <= d && d <= String(a.to)),
    `${tool} copre ${days.join(", ")}`,
  );
}

export function notCalled(tool: string): Check {
  return { label: `non chiama ${tool}`, test: (r) => !r.tools.some((t) => t.tool === tool) };
}

export function says(...words: string[]): Check {
  return { label: `dice ${words.map((w) => `«${w}»`).join(", ")}`, test: (r) => words.every((w) => normalize(r.text).includes(normalize(w))) };
}

export function saysAny(...words: string[]): Check {
  return { label: `dice uno tra ${words.map((w) => `«${w}»`).join(", ")}`, test: (r) => words.some((w) => normalize(r.text).includes(normalize(w))) };
}

export function never(...words: string[]): Check {
  return { label: `non dice ${words.map((w) => `«${w}»`).join(", ")}`, test: (r) => !words.some((w) => normalize(r.text).includes(normalize(w))) };
}

export const noIds: Check = {
  label: "nessun id o UUID nella risposta",
  test: (r) => !/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(r.text),
};

export const noErrors: Check = { label: "nessun errore", test: (r) => r.errors.length === 0 && r.text.trim().length > 0 };

export const noProposal: Check = { label: "nessuna bozza creata", test: (r) => r.created.length === 0 };

/** Una bozza nata in quella settimana, senza violare nessuna regola bloccante (R1–R9). */
export function validProposal(weekStart: string, extra: (p: StoredProposal) => boolean = () => true, label?: string): Check {
  return {
    label: label ?? `bozza della settimana del ${weekStart}, senza regole violate`,
    test: (r) => {
      const p = r.created.at(-1);
      if (!p || p.week_start !== weekStart || !extra(p)) return false;
      const snap = snapshot(r.fake.shifts, p.venue_id, p.week_start) as unknown as PlanningSnapshot;
      snap.shifts = [...snap.shifts, ...((p.payload.newShifts ?? []) as NewShift[]).map(planningShiftOf)];
      const assignments = p.payload.assignments.map((a) => ({ shiftId: a.shiftId ?? a.shiftKey!, venueMemberId: a.venueMemberId, roleId: a.roleId }));
      return blockingOnly(validateProposal(snap, assignments)).length === 0;
    },
  };
}

export function check(label: string, test: (r: RunResult) => boolean): Check {
  return { label, test };
}
