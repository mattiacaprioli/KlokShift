import { fileURLToPath } from "node:url";
import swc from "unplugin-swc";
import { defineConfig } from "vitest/config";

const src = (pkg: string) => fileURLToPath(new URL(`./packages/${pkg}/src/index.ts`, import.meta.url));

export default defineConfig({
  // SWC al posto di esbuild: Nest ha bisogno dei metadati dei decoratori anche nei test.
  plugins: [swc.vite({ module: { type: "es6" } })],
  resolve: {
    // Nei test i pacchetti si leggono dai sorgenti: niente build prima di vitest.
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
    include: ["apps/*/src/**/*.test.ts", "packages/*/src/**/*.test.ts", "evals/**/*.test.ts"],
    restoreMocks: true,
  },
});
