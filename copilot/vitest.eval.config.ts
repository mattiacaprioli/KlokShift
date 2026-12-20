import { fileURLToPath } from "node:url";
import swc from "unplugin-swc";
import { defineConfig } from "vitest/config";

// La batteria di domande (evals/): modello vero, mondo di prova. Lenta e non
// deterministica come i test: per questo sta fuori da `yarn test` e si lancia con `yarn eval`.

const src = (pkg: string) => fileURLToPath(new URL(`./packages/${pkg}/src/index.ts`, import.meta.url));

export default defineConfig({
  plugins: [swc.vite({ module: { type: "es6" } })],
  resolve: {
    alias: {
      "@copilot/contracts": src("contracts"),
      "@copilot/planner": src("planner"),
      "@copilot/db": src("db"),
      "@copilot/llm": src("llm"),
      "@copilot/telemetry": src("telemetry"),
    },
  },
  test: {
    environment: "node",
    include: ["evals/**/*.eval.ts"],
    // Un caso alla volta: un solo modello locale, risposte che non si pestano i piedi.
    fileParallelism: false,
    testTimeout: 300_000,
    hookTimeout: 60_000,
  },
});
