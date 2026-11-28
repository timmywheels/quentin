import { describe, expect, it } from "vitest";
import { filterPath, onCanvas, picture, redaction, subtitles } from "#renderers/layers";
import type { AssetRef } from "#formats/timeline";
import type { Composition } from "#formats/composition";
import type { Plan } from "#renderers/types";
import { composition as example } from "#formats/examples/add-customer";

const logo: AssetRef = { path: "brand/logo.png", sha256: "0".repeat(64) },
  /**
   * A render of a composition, with its work files in /tmp/quentin-render-a1.
   * @param {Composition} composition - The composition.
   * @returns {Plan} The plan.
   */
  plan = (composition: Composition): Plan => ({ composition, format: "mp4", path: (asset) => asset.path, work: "/tmp/quentin-render-a1" });

describe(filterPath, () => {
  it("escapes a path for the option parser and again for the graph parser", { timeout: 1000 }, () => {
    expect.assertions(2);
    expect(filterPath("/tmp/quentin-render-a1/captions.ass")).toBe("/tmp/quentin-render-a1/captions.ass");
    // A colon is escaped once for the option (\:), then that backslash again for the graph (\\:).
    expect(filterPath("/Volumes/Films: Q3, final/it's [1].ass")).toBe(String.raw`/Volumes/Films\\: Q3\, final/it\\\'s \[1\].ass`);
  });
});

describe(onCanvas, () => {
  it("cuts a rect to the canvas, and gives nothing for one entirely off it", { timeout: 1000 }, () => {
    expect.hasAssertions();
    expect(onCanvas({ height: 100, left: 10.4, top: 20.6, width: 200 }, example)).toStrictEqual({ height: 100, left: 10, top: 21, width: 200 });
    expect(onCanvas({ height: 100, left: 1850, top: -40, width: 200 }, example)).toStrictEqual({ height: 60, left: 1850, top: 0, width: 70 });
    expect(onCanvas({ height: 100, left: 2000, top: 0, width: 200 }, example)).toBeNull();
  });
});

describe(redaction, () => {
  it("shrinks the rect to a sixteenth and stretches it back over itself, at the pixel it was cut from, while the overlay lasts", { timeout: 1000 }, () => {
    expect.assertions(1);
    const [layer] = redaction({ at: 2650, duration: 1425, kind: "redact", rect: { height: 53, left: 577, top: 387, width: 576 } }, example);
    // Format yuv444 keeps an odd left and top where they are, and the footage in 4:4:4.
    expect(layer?.("v2", "v3")).toBe(
      "[v2]split[v3k][v3c];[v3c]crop=576:53:577:387,scale=36:3:flags=area,scale=576:53:flags=bicubic[v3p];[v3k][v3p]overlay=577:387:format=yuv444:enable='gte(t,2.65)*lt(t,4.075)'[v3]",
    );
  });

  it("blurs only the part on the canvas, and nothing when none of it is", { timeout: 1000 }, () => {
    expect.assertions(2);
    const [edge] = redaction({ at: 0, duration: 1000, kind: "redact", rect: { height: 40, left: 1900, top: 0, width: 100 } }, example);
    expect(edge?.("v2", "v3")).toContain("crop=20:40:1900:0,scale=1:3:flags=area");
    expect(redaction({ at: 0, duration: 1000, kind: "redact", rect: { height: 40, left: 1920, top: 0, width: 100 } }, example)).toStrictEqual([]);
  });
});

describe(picture, () => {
  it("scales the image to its rect with lanczos and lays it on at exact pixels while the overlay lasts", { timeout: 1000 }, () => {
    expect.assertions(1);
    const [layer] = picture({ asset: logo, at: 0, duration: 7525, kind: "image", rect: { height: 64, left: 41, top: 39, width: 160 } }, 3, 30);
    // Overlay's default yuv420 would round x and y down to even pixels.
    expect(layer?.("v5", "v6")).toBe("[3:v]scale=160:64:flags=lanczos,format=rgba[v6i];[v5][v6i]overlay=x=41:y=39:format=yuv444:enable='gte(t,0)*lt(t,7.525)'[v6]");
  });

  it("loops a fading image for as long as it shows and fades its alpha in from its start and out to its end", { timeout: 1000 }, () => {
    expect.assertions(2);
    const card = { asset: logo, at: 2000, duration: 1000, kind: "image", rect: { height: 64, left: 41, top: 39, width: 160 } } as const,
      [both] = picture({ ...card, fade: { in: 600, out: 200 } }, 3, 30),
      [fadingIn] = picture({ ...card, fade: { in: 600 } }, 3, 30);
    expect(both?.("v5", "v6")).toBe(
      "[3:v]scale=160:64:flags=lanczos,format=rgba,loop=loop=30:size=1,setpts=N/(30*TB)+2/TB,fade=t=in:st=2:d=0.6:alpha=1,fade=t=out:st=2.8:d=0.2:alpha=1[v6i];[v5][v6i]overlay=x=41:y=39:eof_action=pass:format=yuv444[v6]",
    );
    expect(fadingIn?.("v5", "v6")).not.toContain("t=out");
  });

  it("draws nothing for a rect under half a pixel wide or tall, which scale would read as the image's own size", { timeout: 1000 }, () => {
    expect.hasAssertions();
    expect(picture({ asset: logo, at: 0, duration: 1000, kind: "image", rect: { height: 64, left: 40, top: 40, width: 0.4 } }, 3, 30)).toStrictEqual([]);
    expect(picture({ asset: logo, at: 0, duration: 1000, kind: "image", rect: { height: -10, left: 40, top: 40, width: 160 } }, 3, 30)).toStrictEqual([]);
    expect(picture({ asset: logo, at: 0, duration: 1000, kind: "image", rect: { height: 0.6, left: 40, top: 40, width: 0.6 } }, 3, 30)).toHaveLength(1);
  });
});

describe(subtitles, () => {
  it("draws a work file's subtitles with the ass filter, with the fonts folder only when the composition brings fonts", { timeout: 1000 }, () => {
    expect.assertions(2);
    const font: AssetRef = { path: "brand/Brand.ttf", sha256: "0".repeat(64) };
    expect(subtitles(plan(example), "captions.ass")("v8", "v9")).toBe("[v8]ass=filename=/tmp/quentin-render-a1/captions.ass[v9]");
    expect(subtitles(plan({ ...example, fonts: [font] }), "captions.ass")("v8", "v9")).toBe("[v8]ass=filename=/tmp/quentin-render-a1/captions.ass:fontsdir=/tmp/quentin-render-a1/fonts[v9]");
  });
});
