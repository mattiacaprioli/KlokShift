import type { SseEvent } from "@copilot/contracts";
import { tool } from "@langchain/core/tools";
import { FakeToolCallingModel } from "langchain";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { changeReplyOf, ERRORS, isUngroundedAnswer, proposalEventOf, proposalReplyOf, replacementsReplyOf, SCOPE_REPLY, streamCopilotReply, templatesReplyOf } from "./stream.js";

const listVenues = tool(async () => JSON.stringify({ venues: [{ id: "v1", name: "Centro" }] }), {
  name: "klokshift_list_venues",
  description: "Le sedi gestite",
  schema: z.object({}),
});
const call = (id: string) => [{ name: "klokshift_list_venues", args: {}, id }];

function fakeTools() {
  const state = { closed: 0, tokens: [] as string[] };
  const openTools = async (token: string) => {
    state.tokens.push(token);
    return { tools: [listVenues], close: async () => void state.closed++ };
  };
  return { state, openTools };
}

async function collect(events: AsyncIterable<SseEvent>) {
  const out: SseEvent[] = [];
  for await (const e of events) out.push(e);
  return out;
}

const input = { conversationId: "conv-1", venueId: "v1", history: [], text: "Quali sedi gestisco?", token: "token-di-anna", signal: new AbortController().signal };

describe("streamCopilotReply", () => {
  it("meta, poi il tool con la sua etichetta, poi il testo, poi done", async () => {
    const { state, openTools } = fakeTools();
    const model = new FakeToolCallingModel({ toolCalls: [call("c1"), []] });

    const events = await collect(streamCopilotReply(input, { model, openTools }));
    const types = events.map((e) => e.type);

    expect(events[0]).toMatchObject({ type: "meta", conversationId: "conv-1" });
    expect(events).toContainEqual({ type: "tool_start", tool: "klokshift_list_venues", label: "Guardo le sedi" });
    expect(events).toContainEqual({ type: "tool_end", tool: "klokshift_list_venues", ok: true });
    expect(types).toContain("token");
    expect(types.indexOf("tool_end")).toBeLessThan(types.lastIndexOf("token"));
    expect(types.at(-1)).toBe("done");
    expect(state.tokens).toEqual(["token-di-anna"]); // il server MCP riceve il token dell'utente
    expect(state.closed).toBe(1); // la connessione si chiude sempre
  });

  it("se il server MCP non risponde: errore chiaro, nessuna risposta inventata", async () => {
    const model = new FakeToolCallingModel({ toolCalls: [[]] });
    const openTools = async () => {
      throw new Error("ECONNREFUSED");
    };

    const events = await collect(streamCopilotReply(input, { model, openTools }));

    expect(events.map((e) => e.type)).toEqual(["meta", "error", "done"]);
    expect(events[1]).toEqual({ type: "error", code: "mcp_unavailable", message: ERRORS.mcp_unavailable });
  });

  it("se il modello vuole troppi tool, si ferma e lo dice", async () => {
    const { state, openTools } = fakeTools();
    const model = new FakeToolCallingModel({ toolCalls: Array.from({ length: 20 }, (_, i) => call(`c${i}`)) });

    const events = await collect(streamCopilotReply(input, { model, openTools }));

    expect(events).toContainEqual({ type: "error", code: "too_many_steps", message: ERRORS.too_many_steps });
    expect(events.at(-1)).toEqual({ type: "done" });
    expect(state.closed).toBe(1);
  });

  it("uno strumento che rifiuta non è «troppe ricerche»: il modello risponde e basta", async () => {
    const propose = tool(async () => JSON.stringify({ proposalId: "p-1" }), {
      name: "klokshift_propose_schedule",
      description: "Bozza",
      schema: z.object({ templates: z.array(z.object({ templateId: z.string(), days: z.array(z.string()) })) }),
    });
    const openTools = async () => ({ tools: [listVenues, propose], close: async () => {} });
    // Giorni mai scritti dal manager: il guard rifiuta, poi il modello risponde.
    const model = new FakeToolCallingModel({
      toolCalls: [[{ name: "klokshift_propose_schedule", args: { templates: [{ templateId: "t", days: ["lunedì"] }] }, id: "c1" }], []],
    });

    const events = await collect(streamCopilotReply({ ...input, text: "Prepara la settimana dai modelli" }, { model, openTools }));

    expect(events).toContainEqual({ type: "tool_end", tool: "klokshift_propose_schedule", ok: false });
    expect(events.some((e) => e.type === "error")).toBe(false);
    expect(events.at(-1)).toEqual({ type: "done" });
  });

  it("bozza creata: riquadro, risposta scritta dal codice, e il turno finisce lì", async () => {
    const calls: string[] = [];
    const result = { proposalId: "p-1", weekStart: "2026-12-21", newShifts: 10, covered: 10, uncoveredPositions: 5, uncovered: [] };
    const propose = tool(
      async () => {
        calls.push("propose");
        return JSON.stringify(result);
      },
      { name: "klokshift_propose_schedule", description: "Bozza", schema: z.object({ copyFromWeek: z.string() }) },
    );
    const openTools = async () => ({ tools: [listVenues, propose], close: async () => {} });
    // Dopo la bozza il modello vorrebbe continuare: non deve succedere.
    const model = new FakeToolCallingModel({
      toolCalls: [
        [{ name: "klokshift_propose_schedule", args: { copyFromWeek: "2026-12-14" }, id: "c1" }],
        [{ name: "klokshift_propose_schedule", args: { copyFromWeek: "2026-12-14" }, id: "c2" }],
        [],
      ],
    });

    const events = await collect(streamCopilotReply({ ...input, text: "Come la settimana prima" }, { model, openTools }));

    expect(calls).toEqual(["propose"]);
    expect(events.map((e) => e.type).slice(-3)).toEqual(["proposal", "token", "done"]);
    const text = events.find((e) => e.type === "token");
    expect(text).toMatchObject({ text: expect.stringContaining("dal 21 dicembre al 27 dicembre") });
  });

  it("una risposta sui dati senza nessuno strumento non passa: al suo posto cosa sa fare il Copilot", async () => {
    const { state, openTools } = fakeTools();
    // Il modello finto risponde subito, senza tool: ripete prompt e domanda (che parlano di turni).
    const model = new FakeToolCallingModel({ toolCalls: [[]] });
    const logs: unknown[] = [];

    const events = await collect(
      streamCopilotReply({ ...input, text: "Dimmi chi lavora sabato." }, { model, openTools, logToolCall: (e) => logs.push(e) }),
    );

    expect(events.map((e) => e.type)).toEqual(["meta", "token", "done"]);
    expect(events[1]).toEqual({ type: "token", text: SCOPE_REPLY });
    expect(logs).toEqual([]);
    expect(state.closed).toBe(1);
  });

  it("risposta a memoria al primo giro: un secondo tentativo, che legge i dati, e la risposta arriva", async () => {
    const { openTools } = fakeTools();
    // Primo giro: niente strumenti (risposta a memoria). Secondo: chiama il tool e risponde.
    const model = new FakeToolCallingModel({ toolCalls: [[], call("c2"), []] });

    const events = await collect(streamCopilotReply({ ...input, text: "Dimmi chi lavora sabato." }, { model, openTools }));

    const types = events.map((e) => e.type);
    expect(types).toContain("tool_start");
    expect(types).toContain("token");
    expect(types).not.toContain("error");
    expect(types.at(-1)).toBe("done");
  });

  it("ogni tool chiamato finisce nel log, con la conversazione", async () => {
    const { openTools } = fakeTools();
    const model = new FakeToolCallingModel({ toolCalls: [call("c1"), []] });
    const logs: unknown[] = [];

    await collect(streamCopilotReply(input, { model, openTools, logToolCall: (e) => logs.push(e) }));

    expect(logs).toEqual([expect.objectContaining({ event: "copilot.tool_call", tool: "klokshift_list_venues", ok: true, conversationId: "conv-1" })]);
  });
});

describe("isUngroundedAnswer", () => {
  it("blocca le affermazioni sui dati", () => {
    expect(isUngroundedAnswer("Nella sede Porto non ci sono turni sabato.")).toBe(true);
    expect(isUngroundedAnswer("Giulia ha lavorato 32 ore.")).toBe(true);
  });

  it("lascia passare saluti e domande di chiarimento", () => {
    expect(isUngroundedAnswer("Ciao! Come posso aiutarti?")).toBe(false);
    expect(isUngroundedAnswer("Di quale sede vuoi vedere i turni?")).toBe(false);
    expect(isUngroundedAnswer("Prego, a presto.")).toBe(false);
  });
});

describe("proposalEventOf", () => {
  it("dal risultato dello strumento all'evento per la dashboard", () => {
    expect(proposalEventOf(JSON.stringify({ proposalId: "p-1", covered: 12, uncoveredPositions: 2 }))).toEqual({
      type: "proposal",
      proposalId: "p-1",
      summary: "12 posti coperti, 2 scoperti",
    });
    expect(proposalEventOf(JSON.stringify({ proposalId: "p-2", covered: 1, uncoveredPositions: 0 }))?.summary).toBe("1 posto coperto");
  });

  it("niente evento se non c'è una bozza", () => {
    expect(proposalEventOf(JSON.stringify({ proposalId: null, message: "Niente da riempire" }))).toBeNull();
    expect(proposalEventOf("non json")).toBeNull();
  });
});

describe("proposalReplyOf", () => {
  it("poche righe con i numeri veri, posti scoperti raggruppati, giorni saltati", () => {
    const text = proposalReplyOf(
      JSON.stringify({
        proposalId: "p-1",
        weekStart: "2026-12-21",
        newShifts: 10,
        covered: 10,
        uncoveredPositions: 5,
        warnings: 0,
        skipped: ["Cena di sabato 26 dicembre: La sede è chiusa quel giorno."],
        uncovered: [
          { role: "Barman", missing: 1, reason: "Nessuno nel team della sede ha questo ruolo." },
          { role: "Barman", missing: 4, reason: "Nessuno nel team della sede ha questo ruolo." },
        ],
      }),
    )!;
    expect(text).toContain("dal 2026-12-21 al 2026-12-27");
    expect(text).toContain("- **Turni nuovi**: 10");
    expect(text).toContain("- 5 posti da Barman: nessuno nel team della sede ha questo ruolo.");
    expect(text).toContain("- Saltato: Cena di sabato 26 dicembre");
    expect(text).not.toContain("Avvisi");
    expect(text).not.toContain("p-1");
  });

  it("senza bozza non c'è risposta da scrivere", () => {
    expect(proposalReplyOf(JSON.stringify({ proposalId: null, message: "Niente" }))).toBeNull();
  });
});

describe("changeReplyOf", () => {
  it("dice cosa è cambiato, i numeri e gli avvisi", () => {
    const text = changeReplyOf(
      JSON.stringify({
        proposalId: "p-2",
        changes: ["Carlo al posto di Andrea (Sala) · martedì 15 dicembre, Cena 18:00–23:00"],
        covered: 3,
        uncoveredPositions: 1,
        warnings: ["Carlo supera le ore da contratto."],
      }),
    );
    expect(text).toContain("- Carlo al posto di Andrea (Sala) · martedì 15 dicembre, Cena 18:00–23:00");
    expect(text).toContain("**Posti scoperti**: 1");
    expect(text).toContain("**Avviso**: Carlo supera le ore da contratto.");
    expect(text).toMatch(/nuova versione/);
  });

  it("senza bozza nuova: niente risposta fissa (risponde il modello)", () => {
    expect(changeReplyOf(JSON.stringify({ proposalId: null }))).toBeNull();
    expect(changeReplyOf("non json")).toBeNull();
  });
});

describe("templatesReplyOf", () => {
  it("elenca i modelli con gli orari e chiede i giorni", () => {
    const text = templatesReplyOf(JSON.stringify({ templates: [{ name: "Pranzo", startTime: "11:00", endTime: "15:00" }, { name: "Cena" }] }));
    expect(text).toContain("- **Pranzo** 11:00–15:00");
    expect(text).toContain("- **Cena**");
    expect(text).toMatch(/In quali giorni/);
  });
  it("senza modelli lo dice; con un risultato strano non risponde", () => {
    expect(templatesReplyOf(JSON.stringify({ templates: [] }))).toMatch(/non ha modelli/);
    expect(templatesReplyOf(null)).toBeNull();
  });
});

describe("replacementsReplyOf", () => {
  const result = {
    shift: "sabato 19 dicembre, Cena 18:00–23:00",
    published: true,
    role: "Sala",
    replacing: "Andrea Rossi",
    candidates: [
      { name: "Dario Neri", weekHours: "0 h", contractHours: "20 h", warnings: [] },
      { name: "Carlo Bianchi", weekHours: "38 h", contractHours: "40 h", warnings: ["Carlo Bianchi supererebbe le ore da contratto (43 h su 40 h a settimana)."] },
    ],
    unavailable: [{ name: "Fabio Gallo", reason: "Fabio Gallo è assente in quella data." }],
  };

  it("i candidati in ordine con le ore, chi non può e come fare", () => {
    const reply = replacementsReplyOf(JSON.stringify(result))!;
    expect(reply).toContain("Per sostituire Andrea Rossi · sabato 19 dicembre, Cena 18:00–23:00 (Sala) possono:");
    expect(reply).toContain("1. **Dario Neri** · 0 h su 20 h di contratto questa settimana");
    expect(reply).toContain("2. **Carlo Bianchi** · 38 h su 40 h di contratto questa settimana. Avviso: Carlo Bianchi supererebbe");
    expect(reply).toContain("- Fabio Gallo: è assente in quella data.");
    expect(reply).toContain("in Turni");
  });

  it("nessun candidato: lo dice, con i motivi; turno in bozza: anche lì si fa in Turni", () => {
    expect(replacementsReplyOf(JSON.stringify({ ...result, candidates: [] }))).toBe(
      "Per sostituire Andrea Rossi · sabato 19 dicembre, Cena 18:00–23:00 (Sala) non trovo nessuno che rispetti le regole della sede.\n\n- Fabio Gallo: è assente in quella data.",
    );
    expect(replacementsReplyOf(JSON.stringify({ ...result, published: false }))).toContain("Il turno è in bozza: la sostituzione la fai in Turni");
    expect(replacementsReplyOf("Non hai accesso a questa sede.")).toBeNull();
  });

  it("la risposta la scrive il codice e il turno finisce lì", async () => {
    const findReplacements = tool(async () => JSON.stringify(result), {
      name: "klokshift_find_replacements",
      description: "Chi può sostituire",
      schema: z.object({ date: z.string() }),
    });
    const model = new FakeToolCallingModel({ toolCalls: [[{ name: "klokshift_find_replacements", args: { date: "2026-12-19" }, id: "c1" }], [], []] });
    const events = await collect(
      streamCopilotReply(input, { model, openTools: async () => ({ tools: [findReplacements], close: async () => {} }) }),
    );
    const tokens = events.filter((e) => e.type === "token");
    expect(tokens).toHaveLength(1);
    expect(tokens[0]).toMatchObject({ text: expect.stringContaining("**Dario Neri**") });
    expect(events).toContainEqual({ type: "tool_start", tool: "klokshift_find_replacements", label: "Cerco chi può sostituire" });
  });
});
