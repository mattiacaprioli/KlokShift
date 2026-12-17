import { createChatModel, loadLlmConfig } from "@copilot/llm";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import { CASES } from "./cases.js";
import { runCase, type RunResult } from "./harness.js";

// La batteria di domande del Copilot (M5). Gira con il modello del .env (Ollama in
// sviluppo, Bedrock in M5) contro il mondo di prova: `yarn eval`.
// Un caso passa se passano tutti i suoi controlli. Il report va in evals/results/.

if (existsSync(".env")) process.loadEnvFile(".env");
const config = loadLlmConfig(process.env);
const model = createChatModel(config);
const only = process.env.EVAL_ONLY?.split(",").map((s) => s.trim());
const cases = only ? CASES.filter((c) => only.includes(c.id)) : CASES;

interface Row {
  id: string;
  ok: boolean;
  failed: string[];
  seconds: number;
  tools: string[];
  answer: string;
}
const rows: Row[] = [];

describe(`Copilot · ${config.model}`, () => {
  it.each(cases.map((c) => [c.id, c] as const))("%s", async (_id, c) => {
    let result: RunResult;
    try {
      result = await runCase(model, c);
    } catch (err) {
      rows.push({ id: c.id, ok: false, failed: [`errore: ${(err as Error).message}`], seconds: 0, tools: [], answer: "" });
      throw err;
    }
    const failed = c.checks.filter((k) => !k.test(result)).map((k) => k.label);
    rows.push({
      id: c.id,
      ok: failed.length === 0,
      failed,
      seconds: Math.round(result.durationMs / 100) / 10,
      tools: result.tools.map((t) => `${t.tool}${t.ok ? "" : " ✗"} ${JSON.stringify(t.args)}`),
      answer: result.text || result.errors.join(" "),
    });
    // Il dettaglio in console solo per chi fallisce: cosa mancava, strumenti, risposta.
    expect(failed, `\nStrumenti: ${rows.at(-1)!.tools.join("\n  ")}\nRisposta: ${rows.at(-1)!.answer}\n`).toEqual([]);
  });
});

afterAll(() => {
  if (rows.length === 0) return;
  const passed = rows.filter((r) => r.ok).length;
  const score = Math.round((passed / rows.length) * 100);
  const seconds = rows.reduce((s, r) => s + r.seconds, 0);
  console.log(`\n${"=".repeat(60)}\nCopilot eval · ${config.model} · ${passed}/${rows.length} casi (${score}%) · ${Math.round(seconds)} s`);
  for (const r of rows) console.log(`${r.ok ? "✓" : "✗"} ${r.id.padEnd(28)} ${String(r.seconds).padStart(5)} s  ${r.failed.join(" · ")}`);
  console.log("=".repeat(60));

  mkdirSync("evals/results", { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const file = `evals/results/${stamp}-${config.model.replace(/[^\w.-]/g, "_")}.json`;
  writeFileSync(file, JSON.stringify({ model: config.model, score, passed, total: rows.length, seconds, rows }, null, 2));
  console.log(`Report: ${file}`);
});
