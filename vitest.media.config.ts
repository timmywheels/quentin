import { defineConfig } from "vitest/config";

/* Tests run the TypeScript source, never a stale dist/: `quentin` and `#` imports take the source condition. */
const CONDITIONS = ["quentin-source", "module", "node", "development|production"];

/*
 * Tests that film for real: a browser (Playwright's Chromium), ffmpeg and, for the phone,
 * a booted iOS simulator. CI has none of these, so they run on a laptop: pnpm test:media.
 */
export default defineConfig({
  resolve: { conditions: CONDITIONS },
  ssr: { resolve: { conditions: CONDITIONS } },
  test: {
    fileParallelism: false,
    include: ["src/**/*.media.test.ts", "example/**/*.media.test.ts"],
    testTimeout: 300_000,
  },
});
