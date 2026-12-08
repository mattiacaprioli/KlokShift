import { describe, expect, it } from "vitest";
import { createUserClient } from "./client.js";

// Un finto `fetch` che non va in rete: registra le richieste e risponde con una lista vuota.
function fakeFetch() {
  const requests: Request[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    requests.push(new Request(input, init));
    return new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } });
  };
  return { fetch: fetch as typeof globalThis.fetch, requests };
}

const config = { url: "https://test.supabase.co", publishableKey: "sb_publishable_test" };

describe("createUserClient", () => {
  it("manda a Supabase il token dell'utente e la chiave pubblica del progetto", async () => {
    const { fetch, requests } = fakeFetch();
    const client = createUserClient({ ...config, fetch }, "token-di-anna");

    await client.from("venues").select("id");

    const req = requests[0]!;
    expect(new URL(req.url).pathname).toBe("/rest/v1/venues");
    expect(req.headers.get("authorization")).toBe("Bearer token-di-anna");
    expect(req.headers.get("apikey")).toBe("sb_publishable_test");
  });

  it("due utenti, due client: nessuno usa il token dell'altro", async () => {
    const { fetch, requests } = fakeFetch();
    const anna = createUserClient({ ...config, fetch }, "token-di-anna");
    const luca = createUserClient({ ...config, fetch }, "token-di-luca");

    await anna.from("venues").select("id");
    await luca.from("venues").select("id");

    expect(requests.map((r) => r.headers.get("authorization"))).toEqual(["Bearer token-di-anna", "Bearer token-di-luca"]);
  });
});
