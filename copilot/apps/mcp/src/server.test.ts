import { createUserClient } from "@copilot/db";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it } from "vitest";
import { buildServer } from "./server.js";

const CENTRO = "11111111-1111-4111-8111-111111111111"; // sede con «Turni»
const PORTO = "22222222-2222-4222-8222-222222222222"; // sede con solo «Ore»
const ALTRA = "33333333-3333-4333-8333-333333333333"; // sede di un'altra azienda
const TURNO = "44444444-4444-4444-8444-444444444444";

const context = {
  user_id: "user-anna",
  memberships: [
    {
      workspace_id: "ws-1",
      authority: "collaborator",
      status: "active",
      venues: [
        { id: CENTRO, name: "Centro", city: "Milano", closed_at: null, perms: ["shifts", "roster", "any"] },
        { id: PORTO, name: "Porto", city: "Genova", closed_at: null, perms: ["hours", "any"] },
      ],
    },
  ],
};

const shiftRow = (venueId: string) => ({
  id: TURNO,
  venue_id: venueId,
  date: "2026-12-07",
  start_time: "18:00:00",
  end_time: "23:30:00",
  title: "Sera",
  status: "open",
  published_at: null,
  positions_total: 3,
  positions_filled: 1,
  requirements: [{ role_id: "r-1", count: 2, role: { name: "Sala" } }],
  people: [{ status: "assigned", role: { name: "Sala" }, venue_member: { member: { display_name: "Giulia Rossi" } } }],
});

/** Un finto Supabase: risponde per percorso e registra le richieste ai turni. */
function fakeSupabase(shiftVenue: string) {
  const shiftRequests: URL[] = [];
  const fetch = async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    if (url.pathname === "/rest/v1/rpc/get_my_context") return json(context);
    if (url.pathname === "/rest/v1/shifts") {
      shiftRequests.push(url);
      return json([shiftRow(shiftVenue)]);
    }
    return new Response("not found", { status: 404 });
  };
  const supabase = createUserClient(
    { url: "https://test.supabase.co", publishableKey: "pk", fetch: fetch as typeof globalThis.fetch },
    "token-di-anna",
  );
  return { supabase, shiftRequests };
}

function json(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
}

let client: Client;

async function connect(shiftVenue = CENTRO) {
  const fake = fakeSupabase(shiftVenue);
  const server = buildServer({ userId: "user-anna", token: "token-di-anna" }, fake.supabase);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: "test", version: "1.0.0" });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return fake;
}

const text = (result: Awaited<ReturnType<Client["callTool"]>>) => (result.content as { text: string }[])[0]!.text;

afterEach(async () => {
  await client?.close();
});

describe("tool MCP: sedi e turni", () => {
  it("espone 11 tool: 9 di sola lettura, e le due sulla bozza che non toccano i turni", async () => {
    await connect();
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "change_proposal",
      "find_replacements",
      "get_shift",
      "get_worked_hours",
      "list_absences",
      "list_shift_templates",
      "list_shifts",
      "list_staff",
      "list_venues",
      "list_week_templates",
      "propose_schedule",
    ]);
    const writers = tools.filter((t) => !t.annotations?.readOnlyHint);
    expect(writers.map((t) => t.name).sort()).toEqual(["change_proposal", "propose_schedule"]);
    expect(writers.every((t) => t.annotations?.destructiveHint === false)).toBe(true);
  });

  it("list_venues mostra solo le sedi con «Turni»", async () => {
    await connect();
    const result = await client.callTool({ name: "list_venues", arguments: {} });
    expect(result.structuredContent).toEqual({ venues: [{ id: CENTRO, name: "Centro", city: "Milano" }] });
  });

  it("list_shifts su una sede senza «Turni» rifiuta senza leggere i turni", async () => {
    const fake = await connect();
    const result = await client.callTool({ name: "list_shifts", arguments: { venueId: PORTO, from: "2026-12-07", to: "2026-12-13" } });
    expect(result.isError).toBe(true);
    expect(text(result)).toBe("Non hai accesso a questa sede.");
    expect(fake.shiftRequests).toHaveLength(0);
  });

  it("list_shifts filtra sempre per sede e date", async () => {
    const fake = await connect();
    const result = await client.callTool({
      name: "list_shifts",
      arguments: { venueId: CENTRO, from: "2026-12-07", to: "2026-12-13", onlyDrafts: true },
    });
    expect(result.isError).toBeFalsy();
    const params = fake.shiftRequests[0]!.searchParams;
    expect(params.get("venue_id")).toBe(`eq.${CENTRO}`);
    expect(params.getAll("date")).toEqual(["gte.2026-12-07", "lte.2026-12-13"]);
    expect(params.get("published_at")).toBe("is.null");
    expect((result.structuredContent as { shifts: { draft: boolean }[] }).shifts[0]!.draft).toBe(true);
  });

  it("list_shifts dice già chi lavora: nome e ruolo, niente altri dati personali", async () => {
    const fake = await connect();
    const result = await client.callTool({ name: "list_shifts", arguments: { venueId: CENTRO, from: "2026-12-07", to: "2026-12-13" } });
    const shift = (result.structuredContent as { shifts: { people: unknown[]; day: string }[] }).shifts[0]!;
    expect(shift.people).toEqual([{ name: "Giulia Rossi", role: "Sala", status: "assigned" }]);
    expect(shift.day).toBe("lunedì 7 dicembre"); // già scritto: il modello non lo calcola
    expect(fake.shiftRequests[0]!.searchParams.get("select")).toContain("display_name");
    expect(fake.shiftRequests[0]!.searchParams.get("select")).not.toMatch(/email|phone/);
  });

  it("list_shifts rifiuta più di 31 giorni e dice come dividere il periodo", async () => {
    await connect();
    const result = await client.callTool({ name: "list_shifts", arguments: { venueId: CENTRO, from: "2026-12-01", to: "2027-01-15" } });
    expect(result.isError).toBe(true);
    expect(text(result)).toBe(
      "Periodo troppo lungo: al massimo 31 giorni per chiamata. Dividilo: prima dal 2026-12-01 al 2027-01-01, poi dal 2027-01-02 al 2027-01-15.",
    );
  });

  it("get_shift di un turno di un'altra sede risponde come se non esistesse", async () => {
    await connect(ALTRA);
    const result = await client.callTool({ name: "get_shift", arguments: { shiftId: TURNO } });
    expect(result.isError).toBe(true);
    expect(text(result)).toBe("Turno non trovato.");
  });

  it("get_shift restituisce posti per ruolo e assegnati", async () => {
    await connect();
    const result = await client.callTool({ name: "get_shift", arguments: { shiftId: TURNO } });
    const shift = (result.structuredContent as { shift: { requirements: unknown[]; people: unknown[] } }).shift;
    expect(shift.requirements).toEqual([{ roleId: "r-1", role: "Sala", count: 2 }]);
    expect(shift.people).toEqual([{ name: "Giulia Rossi", role: "Sala", status: "assigned" }]);
  });
});
