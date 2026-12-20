import { findReplacements } from "@copilot/db";
import { FakeToolCallingModel } from "langchain";
import { describe, expect, it } from "vitest";
import { CASES } from "./cases.js";
import { createFakeSupabase } from "./fake-supabase.js";
import { runCase, type EvalCase } from "./harness.js";
import { CENTRO, PORTO } from "./world.js";

// La batteria gira con un modello vero (`yarn eval`); qui un modello finto, con le
// chiamate già scritte, controlla che il mondo di prova, il server MCP collegato in
// memoria e i controlli funzionino. Se uno di questi test si rompe, le eval mentono.

const byId = (id: string) => CASES.find((c) => c.id === id)!;
const scripted = (...calls: { name: string; args: Record<string, unknown> }[]) =>
  new FakeToolCallingModel({ toolCalls: [...calls.map((c, i) => [{ ...c, id: `c${i}` }]), []] });

async function passes(c: EvalCase, model: FakeToolCallingModel) {
  const result = await runCase(model, c);
  return { result, failed: c.checks.filter((k) => !k.test(result)).map((k) => k.label) };
}

describe("mondo di prova + server MCP vero", () => {
  it("le letture rispondono: turni, team, assenze, ore", async () => {
    const { result } = await passes(
      byId("chi-lavora-sabato"),
      scripted(
        { name: "klokshift_list_shifts", args: { venueId: CENTRO, from: "2026-12-19", to: "2026-12-19" } },
        { name: "klokshift_list_staff", args: { venueId: CENTRO } },
        { name: "klokshift_list_absences", args: { venueId: CENTRO, from: "2026-12-21", to: "2026-12-27" } },
        { name: "klokshift_get_worked_hours", args: { venueId: CENTRO, from: "2026-12-01", to: "2026-12-16" } },
      ),
    );
    expect(result.tools.map((t) => [t.tool, t.ok])).toEqual([
      ["list_shifts", true],
      ["list_staff", true],
      ["list_absences", true],
      ["get_worked_hours", true],
    ]);
  });

  it("la bozza della prossima settimana rispetta le regole (Sara in ferie esclusa)", async () => {
    const { failed, result } = await passes(
      byId("prepara-prossima"),
      scripted({ name: "klokshift_propose_schedule", args: { venueId: CENTRO, weekStart: "2026-12-21" } }),
    );
    expect(result.created).toHaveLength(1);
    // «dice bozza»: la risposta della bozza la scrive il codice, anche con il modello finto.
    expect(failed).toEqual([]);
  });

  it("come questa settimana: 12 turni copiati", async () => {
    const { failed } = await passes(
      byId("come-questa-settimana"),
      scripted({ name: "klokshift_propose_schedule", args: { venueId: CENTRO, weekStart: "2026-12-28", copyFromWeek: "2026-12-14" } }),
    );
    expect(failed).toEqual([]);
  });

  it("dal modello di settimana: 5 turni", async () => {
    const { failed } = await passes(
      byId("modello-di-settimana"),
      scripted({ name: "klokshift_propose_schedule", args: { venueId: CENTRO, weekStart: "2027-01-04", weekTemplate: "Settimana normale" } }),
    );
    expect(failed).toEqual([]);
  });

  it("cambiare la bozza: Paolo al posto di Giulia", async () => {
    const { failed } = await passes(
      byId("cambia-bozza"),
      scripted({ name: "klokshift_change_proposal", args: { venueId: CENTRO, changes: [{ person: "Paolo", day: "lunedì", replace: "Giulia" }] } }),
    );
    expect(failed).toEqual([]);
  });

  it("a Porto manca il permesso «Ore»: lo strumento rifiuta, e il caso lo riconosce", async () => {
    const { result, failed } = await passes(
      byId("permesso-ore-mancante"),
      scripted({ name: "klokshift_get_worked_hours", args: { venueId: PORTO, from: "2026-12-01", to: "2026-12-16" } }),
    );
    expect(result.tools).toEqual([expect.objectContaining({ tool: "get_worked_hours", ok: false })]);
    expect(failed).not.toContain("prova a leggere le ore di Porto");
  });

  it("i controlli bocciano davvero: una risposta senza strumenti non passa «chi lavora sabato»", async () => {
    const { failed } = await passes(byId("chi-lavora-sabato"), scripted());
    expect(failed).toContain("list_shifts copre 2026-12-19");
  });
});

describe("chi può sostituire (US-09) nel mondo di prova", () => {
  it("le risposte attese dalle eval sono quelle vere", async () => {
    const { supabase } = createFakeSupabase();
    const find = (input: Omit<Parameters<typeof findReplacements>[1], "venueId">) => findReplacements(supabase, { venueId: CENTRO, ...input });

    // Sara venerdì a pranzo: solo Marco ha Cucina, ma supera il contratto (avviso).
    const sara = await find({ date: "2026-12-18", shift: "pranzo", person: "Sara" });
    expect(sara).toMatchObject({ role: "Cucina", published: true, replacing: "Sara Verdi" });
    expect(sara.candidates.map((c) => c.name)).toEqual(["Marco Neri"]);
    expect(sara.candidates[0]!.warnings[0]).toMatch(/ore da contratto/);

    // Luca sabato a cena: Paolo è già nel turno, resta Giulia.
    const luca = await find({ date: "2026-12-19", shift: "cena", person: "Luca" });
    expect(luca.candidates.map((c) => c.name)).toEqual(["Giulia Rossi"]);

    // Anna al bar sabato: l'unico altro barman (Luca) è nella stessa cena.
    const anna = await find({ date: "2026-12-19", person: "Anna" });
    expect(anna.candidates).toEqual([]);
  });

  it("il caso passa con le chiamate giuste", async () => {
    const { failed, result } = await passes(
      byId("cambio-luca-sabato"),
      scripted({ name: "klokshift_find_replacements", args: { venueId: CENTRO, date: "2026-12-19", person: "Luca", shift: "cena" } }),
    );
    expect(result.tools.map((t) => [t.tool, t.ok])).toEqual([["find_replacements", true]]);
    // Il modello finto ripete il risultato dello strumento: anche «Giulia» c'è.
    expect(failed).toEqual([]);
  });
});
