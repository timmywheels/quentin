import type { Build, PassContext } from "#contracts/plugins";
import { cutBuild, cutFilm, onBench, runPass } from "#passes/look-fixture";
import { describe, expect, it } from "vitest";
import { script, timeline } from "#formats/examples/add-customer";
import type { Composition } from "#formats/composition";
import { encodePng } from "#core/png";
import { outro } from "#passes/outro";

/* The cut example with the address bar's text and a camera running to its end, and one ending before it. */
const ENDING: Build = {
    ...cutBuild,
    composition: {
      ...cutFilm,
      overlays: [
        { at: 0, duration: 7525, kind: "text", rect: { height: 18, left: 0, top: 0, width: 400 }, style: "caption", text: "localhost:3000/customers" },
        { at: 2000, duration: 5525, kind: "camera", rect: { height: 540, left: 0, top: 0, width: 960 } },
        { at: 0, duration: 1000, kind: "highlight", rect: { height: 10, left: 0, top: 0, width: 10 } },
      ],
    },
  },
  /**
   * Runs the outro with a 400×100 logo in the store.
   * @param {{ context: PassContext }} bench - The test's context.
   * @returns {Promise<Composition>} The composition.
   */
  carded = async ({ context }: { context: PassContext }): Promise<Composition> => {
    const logo = await context.store.put("brand/logo.png", await encodePng({ format: "rgba", height: 100, pixels: new Uint8Array(160_000), width: 400 })),
      built = await outro({ background: "#C7D2FE", lines: ["Try it free at example.com"] }).run(ENDING, { ...context, brand: { logo, name: "Example" } });
    return built.composition ?? cutFilm;
  };

describe(outro, () => {
  it("holds the film's last frame for three seconds more, adding no caption or sound", { timeout: 5000 }, async () => {
    expect.hasAssertions();
    const made = await onBench(carded);
    expect(made.duration).toBe(10_525);
    expect(made.video.at(-1)).toStrictEqual({ at: 7525, duration: 3000, hold: 9100 });
    expect(made.captions).toStrictEqual(cutFilm.captions);
    expect(made.audio).toStrictEqual(cutFilm.audio);
  });

  it("fades a card in over the window, then the logo, large and centred, and the lines under it", { timeout: 5000 }, async () => {
    expect.hasAssertions();
    const made = await onBench(carded);
    expect(made.overlays.slice(3)).toMatchObject([
      { at: 7525, duration: 3000, fade: { in: 600 }, kind: "image", rect: { height: 1080, left: 0, top: 0, width: 1920 } },
      { at: 8125, duration: 2400, fade: { in: 400 }, kind: "image", rect: { height: 112, left: 736, top: 425, width: 448 } },
      { at: 8125, duration: 2400, fade: { in: 400 }, kind: "text", rect: { height: 62, left: 160, top: 593, width: 1600 }, style: "outro", text: "Try it free at example.com" },
    ]);
    // The card is the background, stored by its content; the logo is the brand's.
    expect(JSON.stringify(made.overlays.slice(3, 5))).toMatch(/"path":"outro\/card-[0-9a-f]{16}\.png".*"path":"brand\/logo\.png"/u);
    expect(made.styles.outro).toStrictEqual({ align: "center", color: "#141414", font: "Inter", size: 52 });
  });

  it("runs what reached the film's end on under the fade, fading text out with it, and leaves the rest", { timeout: 5000 }, async () => {
    expect.assertions(1);
    const made = await onBench(carded);
    expect(made.overlays.slice(0, 3)).toStrictEqual([
      { at: 0, duration: 8125, fade: { out: 600 }, kind: "text", rect: { height: 18, left: 0, top: 0, width: 400 }, style: "caption", text: "localhost:3000/customers" },
      { at: 2000, duration: 6125, kind: "camera", rect: { height: 540, left: 0, top: 0, width: 960 } },
      { at: 0, duration: 1000, kind: "highlight", rect: { height: 10, left: 0, top: 0, width: 10 } },
    ]);
  });

  it("shows the lines alone, centred, and says so, when the brand has no logo", { timeout: 5000 }, async () => {
    expect.assertions(2);
    const logged = await onBench(async (bench) => {
      const built = await outro({ lines: ["Try it free"], ms: 2000 }).run(cutBuild, bench.context);
      expect(built.composition?.overlays).toMatchObject([
        { at: 7525, duration: 2000, kind: "image", rect: { top: 0 } },
        { at: 8125, duration: 1400, kind: "text", rect: { top: 509 } },
      ]);
      return bench.logged;
    });
    expect(logged).toStrictEqual(["outro: Example has no logo, so the end card shows the lines alone."]);
  });

});

describe("outro's contract", () => {
  it("asks for the cut first", { timeout: 5000 }, async () => {
    expect.assertions(1);
    await expect(runPass(outro(), { script, timeline })).rejects.toThrow("Run the cut pass first.");
  });

  it("is keyed by its options and reads the brand's logo", { timeout: 1000 }, () => {
    expect.assertions(2);
    expect(outro({ lines: ["Try it free"], ms: 2000 }).settings).toStrictEqual({ lines: ["Try it free"], ms: 2000 });
    expect(outro().uses).toStrictEqual(["brand.logo"]);
  });
});
