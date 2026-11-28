import { defineConfig } from "vitest/config";

/* Tests run the TypeScript source, never a stale dist/: `quentin` and `#` imports take the source condition. */
const CONDITIONS = ["quentin-source", "module", "node", "development|production"];

/* The suite CI runs: no browser, no ffmpeg, no simulator. Those films run in test:media. */
export default defineConfig({
  resolve: { conditions: CONDITIONS },
  ssr: { resolve: { conditions: CONDITIONS } },
  test: {
    exclude: ["**/node_modules/**", "**/*.media.test.ts"],
    include: ["src/**/*.test.ts", "example/**/*.test.ts"],
  },
});
