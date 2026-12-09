import { describe, expect, it } from "vitest";
import { createUserClient } from "./client.js";
import { createProposalStore, ProposalError } from "./proposals.js";

interface Call {
  url: string;
  method: string;
  body: unknown;
}

/** Un Supabase finto: risponde secondo il percorso chiesto, e registra le richieste. */
function storeWith(routes: Record<string, { status?: number; body: unknown }>) {
  const calls: Call[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : null });
    const path = new URL(url).pathname.replace("/rest/v1/", "");
    const route = routes[path];
    if (!route) return new Response(JSON.stringify({ message: `no route ${path}` }), { status: 500 });
    return new Response(JSON.stringify(route.body), {
      status: route.status ?? 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  const client = createUserClient({ url: "https://test.supabase.co", publishableKey: "pk", fetch: fetch as typeof globalThis.fetch }, "t");
  return { store: createProposalStore(client), calls };
}

const PAYLOAD = {
  assignments: [
    { shiftId: "s-1", venueMemberId: "vm-emma", roleId: "r-sala", reason: "Più lontana dal contratto", warnings: [] },
    {
      shiftId: "s-2",
      venueMemberId: "vm-luca",
      roleId: null,
      reason: "Unico disponibile",
      warnings: [{ rule: "R6", message: "Riposo sotto le 11 ore" }],
    },
  ],
  uncovered: [{ shiftId: "s-2", roleId: "r-sala", missing: 2, reason: "Nessuno libero" }],
};

const ROW = {
  id: "p-1",
  venue_id: "v-centro",
  week_start: "2026-12-14",
  version: 2,
  status: "pending",
  source: "chat",
  created_at: "2026-12-09T10:00:00Z",
  decided_at: null,
  conversation_id: "conv-1",
  decision_note: null,
  payload: PAYLOAD,
};

describe("createProposalStore", () => {
  it("l'elenco conta coperti, posti scoperti e avvisi, con i filtri", async () => {
    const { store, calls } = storeWith({ ai_proposals: { body: [ROW] } });
    const page = await store.list({ venueId: "v-centro", status: "pending", weekStart: "2026-12-14" });
    expect(page.proposals[0]).toMatchObject({ id: "p-1", weekStart: "2026-12-14", covered: 2, uncoveredPositions: 2, warnings: 1 });
    expect(page.nextCursor).toBeNull();
    const url = decodeURIComponent(calls[0]!.url);
    expect(url).toContain("venue_id=eq.v-centro");
    expect(url).toContain("status=eq.pending");
    expect(url).toContain("week_start=eq.2026-12-14");
    expect(url).toContain("order=created_at.desc,id.desc");
  });

  it("a pagine: una riga in più dice che ce n'è un'altra, il cursore riparte da lì", async () => {
    const rows = [1, 2, 3].map((n) => ({ ...ROW, id: `0000000${n}-0000-4000-8000-000000000000`, created_at: `2026-12-0${n}T10:00:00Z` }));
    const { store, calls } = storeWith({ ai_proposals: { body: rows } });
    const first = await store.list({ status: "decided", limit: 2 });
    expect(first.proposals).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();
    expect(decodeURIComponent(calls[0]!.url)).toContain("status=neq.pending");

    await store.list({ status: "decided", limit: 2, cursor: first.nextCursor! });
    expect(decodeURIComponent(calls[1]!.url)).toContain(
      "or=(created_at.lt.2026-12-02T10:00:00Z,and(created_at.eq.2026-12-02T10:00:00Z,id.lt.00000002-0000-4000-8000-000000000000))",
    );
  });

  it("un cursore manomesso è un errore, non una query", async () => {
    const { store, calls } = storeWith({ ai_proposals: { body: [] } });
    await expect(store.list({ cursor: "non-un-cursore" })).rejects.toEqual(new ProposalError("proposal_invalid"));
    expect(calls).toEqual([]);
  });

  it("la bozza arriva con orari, nomi e ruoli di oggi, e la posizione di ogni assegnazione", async () => {
    const { store } = storeWith({
      ai_proposals: { body: ROW },
      shifts: {
        body: [
          { id: "s-1", date: "2026-12-15", start_time: "18:00:00", end_time: "23:00:00", title: "Cena" },
          { id: "s-2", date: "2026-12-16", start_time: "11:00:00", end_time: "15:00:00", title: "Pranzo" },
        ],
      },
      venue_members: {
        body: [
          { id: "vm-emma", member: { display_name: "Emma Rossi" } },
          { id: "vm-luca", member: { display_name: "Luca Bianchi" } },
        ],
      },
      venue_roles: { body: [{ id: "r-sala", name: "Sala" }] },
    });
    const view = await store.get("p-1");
    expect(view?.assignments[0]).toEqual({
      index: 0,
      shiftId: "s-1",
      shift: { date: "2026-12-15", startTime: "18:00", endTime: "23:00", title: "Cena" },
      newShift: false,
      venueMemberId: "vm-emma",
      person: "Emma Rossi",
      roleId: "r-sala",
      role: "Sala",
      reason: "Più lontana dal contratto",
      warnings: [],
      applied: null,
    });
    expect(view?.assignments[1]).toMatchObject({ index: 1, person: "Luca Bianchi", role: null });
    expect(view?.uncovered[0]).toMatchObject({ shift: { title: "Pranzo" }, role: "Sala", missing: 2 });
  });

  it("dopo un'approvazione parziale si sa quali righe sono entrate nei turni", async () => {
    const { store } = storeWith({
      ai_proposals: {
        body: { ...ROW, status: "partially_approved", applied: [{ shiftId: "s-2", venueMemberId: "vm-luca", assignmentId: "a-9" }] },
      },
      shifts: { body: [] },
      venue_members: { body: [] },
      venue_roles: { body: [] },
    });
    const view = await store.get("p-1");
    expect(view?.assignments.map((a) => a.applied)).toEqual([false, true]);
  });

  it("un turno cancellato nel frattempo resta nella bozza, senza orari", async () => {
    const { store } = storeWith({
      ai_proposals: { body: ROW },
      shifts: { body: [] },
      venue_members: { body: [] },
      venue_roles: { body: [] },
    });
    const view = await store.get("p-1");
    expect(view?.assignments[0]).toMatchObject({ shift: null, person: null });
  });

  it("una bozza non visibile è null", async () => {
    const { store, calls } = storeWith({ ai_proposals: { body: [] } });
    expect(await store.get("p-x")).toBeNull();
    expect(calls).toHaveLength(1); // niente etichette da cercare
  });

  it("approva tutto senza indici, una parte con gli indici", async () => {
    const result = { status: "partially_approved", applied: [{ shiftId: "s-1", venueMemberId: "vm-emma", assignmentId: "a-1" }] };
    const { store, calls } = storeWith({ "rpc/apply_copilot_proposal": { body: result } });
    await store.approve("p-1");
    expect(await store.approve("p-1", [0])).toEqual(result);
    expect(calls[0]?.body).toEqual({ p_proposal: "p-1" });
    expect(calls[1]?.body).toEqual({ p_proposal: "p-1", p_indexes: [0] });
  });

  it("i conflitti arrivano dal DETAIL, già letti", async () => {
    const conflicts = [{ rule: "R3", message: "Emma Rossi è assente in quella data.", shiftId: "s-1", venueMemberId: "vm-emma" }];
    const { store } = storeWith({
      "rpc/apply_copilot_proposal": {
        status: 400,
        body: { code: "P0001", message: "proposal_conflicts", details: JSON.stringify(conflicts), hint: null },
      },
    });
    const error = await store.approve("p-1").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProposalError);
    expect(error).toMatchObject({ code: "proposal_conflicts", conflicts });
  });

  it("una bozza già decisa ha un codice leggibile", async () => {
    const { store } = storeWith({
      "rpc/reject_copilot_proposal": { status: 400, body: { code: "55000", message: "proposal_not_pending", details: null } },
    });
    await expect(store.reject("p-1", "Troppi avvisi")).rejects.toEqual(new ProposalError("proposal_not_pending"));
  });

  it("il rifiuto passa la nota solo se c'è", async () => {
    const { store, calls } = storeWith({ "rpc/reject_copilot_proposal": { body: null } });
    await store.reject("p-1");
    await store.reject("p-1", "Troppi avvisi");
    expect(calls[0]?.body).toEqual({ p_proposal: "p-1" });
    expect(calls[1]?.body).toEqual({ p_proposal: "p-1", p_note: "Troppi avvisi" });
  });

  it("i turni nuovi: orari dalla bozza finché non nascono, poi dal database", async () => {
    const withNew = {
      ...ROW,
      payload: {
        newShifts: [{ key: "n1", date: "2026-12-14", title: "Pranzo", startTime: "11:00", endTime: "15:00" }],
        assignments: [{ shiftKey: "n1", venueMemberId: "vm-emma", roleId: null, reason: "", warnings: [] }],
        uncovered: [{ shiftKey: "n1", roleId: "r-sala", missing: 1, reason: "" }],
      },
    };
    const pending = storeWith({
      ai_proposals: { body: withNew },
      venue_members: { body: [{ id: "vm-emma", member: { display_name: "Emma Rossi" } }] },
      venue_roles: { body: [] },
    });
    const view = await pending.store.get("p-1");
    expect(view).toMatchObject({ newShifts: 1 });
    expect(view?.assignments[0]).toMatchObject({
      shiftId: "new:n1",
      newShift: true,
      shift: { date: "2026-12-14", startTime: "11:00", title: "Pranzo" },
      applied: null,
    });
    expect(view?.uncovered[0]).toMatchObject({ shiftId: "new:n1", newShift: true });
    expect(pending.calls.some((c) => c.url.includes("/shifts"))).toBe(false);

    const approved = storeWith({
      ai_proposals: {
        body: {
          ...withNew,
          status: "approved",
          created_shifts: { n1: "s-nato" },
          applied: [{ index: 0, shiftId: "s-nato", venueMemberId: "vm-emma", assignmentId: "a-1" }],
        },
      },
      shifts: { body: [{ id: "s-nato", date: "2026-12-14", start_time: "11:30:00", end_time: "15:00:00", title: "Pranzo" }] },
      venue_members: { body: [] },
      venue_roles: { body: [] },
    });
    const after = await approved.store.get("p-1");
    expect(after?.assignments[0]).toMatchObject({ shiftId: "s-nato", applied: true, shift: { startTime: "11:30" } });
  });
});
