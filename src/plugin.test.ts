import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";

/* What quentin/plugin gives a plugin author, sorted. */
const PLUGIN_EXPORTS = [
  "actionsOf",
  "audioMs",
  "centre",
  "checkLines",
  "companionsOf",
  "describeAction",
  "drawing",
  "eachLineOnce",
  "encodePng",
  "film",
  "firstShownFrom",
  "fit",
  "isAction",
  "isShown",
  "nearestOutputTime",
  "outputTime",
  "parseColour",
  "placement",
  "renderName",
  "shownActions",
  "sourceTime",
  "toCanvasPoint",
  "toCanvasRect",
  "withOverlays",
];

describe("the public entry points", () => {
  it("give a plugin author the shown-actions rule, the clock, the geometry, describeAction and what a look pass draws with", async () => {
    expect.assertions(2);
    const plugin = await import("#plugin"),
      manifest: unknown = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
    expect(Object.keys(plugin).toSorted()).toStrictEqual(PLUGIN_EXPORTS);
    expect(manifest).toMatchObject({
      exports: { "./plugin": { default: "./dist/plugin.js", "quentin-source": "./src/plugin.ts", types: "./dist/plugin.d.ts" } },
    });
  }, 5000);

  it("keep the helpers that only tests use out of the package's surface", async () => {
    expect.assertions(4);
    const [anthropic, elevenlabs, say, ffmpeg] = await Promise.all([
      import("#adapters/anthropic"),
      import("#adapters/elevenlabs"),
      import("#adapters/say"),
      import("#renderers/ffmpeg"),
    ]);
    expect(Object.keys(anthropic)).toStrictEqual(["anthropic"]);
    expect(Object.keys(elevenlabs)).toStrictEqual(["elevenlabs"]);
    expect(Object.keys(say)).toStrictEqual(["say"]);
    expect(Object.keys(ffmpeg)).toStrictEqual(["ffmpeg"]);
  }, 5000);

  it("export the format checks, but not the clip arithmetic they share with the passes", async () => {
    expect.assertions(2);
    const names = Object.keys(await import("#index"));
    expect(names).toStrictEqual(expect.arrayContaining(["checkComposition", "checkScript", "checkTimeline"]));
    expect(names).not.toContain("clipLength");
  }, 5000);
});
