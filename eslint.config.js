// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require("eslint/config");
const expoConfig = require("eslint-config-expo/flat");

module.exports = defineConfig([
  expoConfig,
  {
    rules: {
      // Reanimated shared values are mutated via `.value` by design (e.g.
      // `scale.value = withTiming(...)`). The React Compiler immutability rule
      // flags every such assignment as a false positive, so it's disabled here.
      "react-hooks/immutability": "off",
    },
  },
  {
    ignores: [
      "dist/*",
      // Bundle della dashboard: è output di Vite, non codice sorgente.
      "web/dist/*",
      // Il Copilot è un progetto a parte (copilot/, ADR-0010): suoi pacchetti e suo
      // tsconfig. Le regole dell'app Expo non lo risolvono (import/no-unresolved).
      "copilot/**",
      ".expo/*",
      "node_modules/*",
      "android/*",
      "ios/*",
      "expo-env.d.ts",
    ],
  },
]);
