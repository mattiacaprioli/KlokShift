import { createUserClient } from "@copilot/db";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it } from "vitest";
import { buildServer } from "./server.js";

const CENTRO = "11111111-1111-4111-8111-111111111111"; // «Turni», a volte anche «Team»
const PORTO = "22222222-2222-4222-8222-222222222222"; // solo «Ore»

const venue = (id: string, name: string, perms: string[]) => ({ id, name, city: null, closed_at: null, perms });

function contextWith(centroPerms: string[]) {
  return {
    user_id: "user-anna",
    memberships: [
      {
        workspace_id: "ws-1",
        authority: "collaborator",
        status: "active",
        venues: [venue(CENTRO, "Centro", centroPerms), venue(PORTO, "Porto", ["hours", "any"])],
      },
    ],
  };
}

const staffRows = [
  {
    id: "vm-marco",
    employment_type: "fisso",
    member: { id: "m-marco", display_name: "Marco", status: "active" },
    roles: [{ role: { id: "r-sala", name: "Sala", archived_at: null } }, { role: { id: "r-old", name: "Vecchio", archived_at: "2026-01-01" } }],
  },
  {
    id: "vm-sara",
    employment_type: "a_chiamata",
    member: { id: "m-sara", display_name: "Sara", status: "active" },
    roles: [],
  },
  {
    id: "vm-nuovo",
    employment_type: "fisso",
    member: { id: "m-nuovo", display_name: "Nuovo", status: "invited" },
    roles: [],
  },
];

const absenceRows = [
  { id: "a-1", member_id: "m-marco", start_date: "2026-12-11", end_date: "2026-12-11", start_time: null, end_time: null, status: "approved" },
  { id: "a-2", member_id: "m-di-un-altra-sede", start_date: "2026-12-11", end_date: "2026-12-12", start_time: null, end_time: null, status: "approved" },
];

const hoursRows = [
  { member_id: "m-marco", member_name: "Marco", venue_id: PORTO, shifts_count: 12, hours: 74.5, approved_hours: 70, to_review_count: 1 },
  { member_id: "m-marco", member_name: "Marco", venue_id: CENTRO, shifts_count: 3, hours: 18, approved_hours: 18, to_review_count: 0 },
];

function json(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
}

/** Finto Supabase: risponde per percorso e registra chi è stato chiamato e con quali argomenti. */
function fakeSupabase(centroPerms: string[]) {
  const calls: { path: string; body: unknown }[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const path = new URL(req.url).pathname;
    calls.push({ path, body: req.method === "POST" ? await req.clone().json() : null });
    switch (path) {
      case "/rest/v1/rpc/get_my_context":
        return json(contextWith(centroPerms));
      case "/rest/v1/venue_members":
        return json(staffRows);
      case "/rest/v1/member_hr":
        return json([{ member_id: "m-marco", contract_hours: 40, contract_period: "week" }]);
      case "/rest/v1/rpc/get_absence_availability":
        return json(absenceRows);
      case "/rest/v1/rpc/get_workspace_hours_summary":
        return json(hoursRows);
      default:
        return new Response("not found", { status: 404 });
    }
  };
  const supabase = createUserClient({ url: "https://test.supabase.co", publishableKey: "pk", fetch: fetch as typeof globalThis.fetch }, "t");
  return { supabase, calls };
}

let client: Client;

async function connect(centroPerms = ["shifts", "roster", "any"]) {
  const fake = fakeSupabase(centroPerms);
  const server = buildServer({ userId: "user-anna", token: "t" }, fake.supabase);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: "test", version: "1.0.0" });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return fake;
}

const text = (result: Awaited<ReturnType<Client["callTool"]>>) => (result.content as { text: string }[])[0]!.text;
const data = <T>(result: Awaited<ReturnType<Client["callTool"]>>) => result.structuredContent as T;

afterEach(async () => {
  await client?.close();
});

describe("list_staff", () => {
  it("solo persone attive, solo ruoli non archiviati, niente contratto senza «Team»", async () => {
    const fake = await connect();
    const result = await client.callTool({ name: "list_staff", arguments: { venueId: CENTRO } });
    const { staff } = data<{ staff: { name: string; roles: string[]; contract?: unknown }[] }>(result);

    expect(staff.map((p) => p.name)).toEqual(["Marco", "Sara"]);
    expect(staff[0]!.roles).toEqual(["Sala"]);
    expect(staff.every((p) => p.contract === undefined)).toBe(true);
    expect(fake.calls.some((c) => c.path === "/rest/v1/member_hr")).toBe(false);
  });

  it("con «Team» aggiunge le ore da contratto", async () => {
    await connect(["shifts", "staff", "roster", "any"]);
    const result = await client.callTool({ name: "list_staff", arguments: { venueId: CENTRO } });
    const { staff } = data<{ staff: { name: string; contract?: { hours: number } }[] }>(result);
    expect(staff.find((p) => p.name === "Marco")?.contract).toEqual({ hours: 40, period: "week" });
  });

  it("con `role` solo chi ha quel ruolo (maiuscole e accenti non contano)", async () => {
    await connect();
    const sala = data<{ staff: { name: string }[] }>(await client.callTool({ name: "list_staff", arguments: { venueId: CENTRO, role: "sala" } }));
    expect(sala.staff.map((p) => p.name)).toEqual(["Marco"]);
    const none = data<{ staff: unknown[]; note?: string }>(await client.callTool({ name: "list_staff", arguments: { venueId: CENTRO, role: "Bar" } }));
    expect(none).toMatchObject({ staff: [], note: "Nessuno nella sede ha il ruolo «Bar»." });
  });
});

describe("list_absences", () => {
  it("solo le persone della sede, e mai il tipo di assenza", async () => {
    await connect();
    const result = await client.callTool({ name: "list_absences", arguments: { venueId: CENTRO, from: "2026-12-07", to: "2026-12-13" } });
    const { absences } = data<{ absences: Record<string, unknown>[] }>(result);

    expect(absences).toHaveLength(1);
    expect(absences[0]).toMatchObject({ name: "Marco", from: "2026-12-11", status: "approved" });
    expect(absences[0]).not.toHaveProperty("kind");
  });

  it("rifiuta una sede senza «Turni»", async () => {
    await connect();
    const result = await client.callTool({ name: "list_absences", arguments: { venueId: PORTO, from: "2026-12-07", to: "2026-12-13" } });
    expect(result.isError).toBe(true);
    expect(text(result)).toBe("Non hai accesso a questa sede.");
  });
});

describe("get_worked_hours", () => {
  it("senza «Ore» sulla sede rifiuta", async () => {
    await connect();
    const result = await client.callTool({ name: "get_worked_hours", arguments: { venueId: CENTRO, from: "2026-11-01", to: "2026-11-30" } });
    expect(result.isError).toBe(true);
    expect(text(result)).toContain("«Ore»");
  });

  it("usa la RPC della schermata Ore, con la fine esclusa, e tiene solo la sede chiesta", async () => {
    const fake = await connect();
    const result = await client.callTool({ name: "get_worked_hours", arguments: { venueId: PORTO, from: "2026-11-01", to: "2026-11-30" } });

    const call = fake.calls.find((c) => c.path === "/rest/v1/rpc/get_workspace_hours_summary");
    expect(call?.body).toEqual({ p_workspace: "ws-1", p_from: "2026-11-01", p_to: "2026-12-01" });

    const { people, totalHours } = data<{ people: { name: string; hours: number }[]; totalHours: number }>(result);
    expect(people).toEqual([{ memberId: "m-marco", name: "Marco", shifts: 12, hours: 74.5, approvedHours: 70, toReview: 1 }]);
    expect(totalHours).toBe(74.5);
  });
});
