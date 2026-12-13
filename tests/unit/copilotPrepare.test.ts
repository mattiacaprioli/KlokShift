import { describe, expect, it } from "vitest";
import { CopilotApiError, createCopilotApi } from "../../web/src/copilot/api";
import { nothingMessage, prepareErrorMessage, prepareWeeks } from "../../web/src/copilot/prepare";

const SUNDAY = new Date("2026-12-13T12:00:00Z");

describe("prepareWeeks", () => {
  it("solo settimane non iniziate, dalla prossima", () => {
    const { options, initial } = prepareWeeks("2026-12-07", SUNDAY);
    expect(options[0]).toEqual({ value: "2026-12-14", label: expect.stringContaining("(prossima)") });
    expect(options).toHaveLength(6);
    expect(initial).toBe("2026-12-14"); // la settimana in vista è iniziata: si propone la prossima
  });

  it("parte dalla settimana in vista se è futura, anche se è lontana", () => {
    expect(prepareWeeks("2027-01-04", SUNDAY).initial).toBe("2027-01-04");
    const far = prepareWeeks("2027-06-07", SUNDAY);
    expect(far.initial).toBe("2027-06-07");
    expect(far.options.at(-1)?.value).toBe("2027-06-07");
  });
});

describe("messaggi", () => {
  it("dice perché non c'è una bozza e traduce gli errori", () => {
    expect(nothingMessage("empty_source")).toMatch(/settimana prima/);
    expect(nothingMessage("all_covered")).toMatch(/già tutti coperti/);
    expect(prepareErrorMessage(new CopilotApiError("week_started"))).toMatch(/già iniziata/);
    expect(prepareErrorMessage(new Error("boh"))).toMatch(/Riprova/);
  });
});

describe("api.prepareWeek", () => {
  it("manda la richiesta e legge il risultato; i rifiuti diventano codici", async () => {
    const calls: { url: string; body: unknown }[] = [];
    let answer = () => new Response(JSON.stringify({ proposalId: "p-1", reason: null }), { status: 200 });
    const api = createCopilotApi({
      baseUrl: "http://localhost:3100",
      getToken: async () => "tok",
      fetch: (async (url: string, init: RequestInit) => {
        calls.push({ url, body: JSON.parse(String(init.body)) });
        return answer();
      }) as typeof fetch,
    });
    const input = { venueId: "v-1", weekStart: "2027-01-04", from: "week_template" as const, weekTemplateId: "w-1" };
    expect(await api.prepareWeek(input)).toEqual({ proposalId: "p-1", reason: null });
    expect(calls[0]).toEqual({ url: "http://localhost:3100/copilot/proposals/prepare", body: input });

    answer = () => new Response(JSON.stringify({ error: "week_started" }), { status: 400 });
    await expect(api.prepareWeek({ venueId: "v-1", weekStart: "2026-12-07", from: "drafts" })).rejects.toEqual(
      new CopilotApiError("week_started"),
    );
  });
});
