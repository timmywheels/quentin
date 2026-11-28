import { describe, expect, it } from "vitest";
import { drawHighlight, highlightLayer, outlineOf } from "#renderers/highlights";
import type { HighlightOverlay } from "#renderers/types";
import { decodePng } from "#renderers/png-read";
import { composition as example } from "#formats/examples/add-customer";

const SAVE: HighlightOverlay = { at: 4975, duration: 600, kind: "highlight", rect: { height: 53, left: 1080, top: 744, width: 192 } },
  /**
   * One pixel of a drawn highlight: red, green, blue and alpha.
   * @param {Uint8Array} png - The PNG.
   * @param {number} left - The pixel's column.
   * @param {number} top - Its row.
   * @returns {Promise<number[]>} Its channels.
   */
  pixelOf = async (png: Uint8Array, left: number, top: number): Promise<number[]> => {
    const image = await decodePng(png),
      at = (top * image.width + left) * 4;
    return [...image.pixels.subarray(at, at + 4)];
  };

describe(outlineOf, () => {
  it("draws a 4px line two line-widths outside the control at 1080p, with a pixel's room for its soft edge", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(outlineOf(SAVE.rect, example)).toStrictEqual({ image: { height: 79, left: 1067, top: 731, width: 218 }, line: 4, radius: 14 });
  });
});

describe(drawHighlight, () => {
  it("draws the outline in the highlight colour, clear inside and around it", { timeout: 5000 }, async () => {
    expect.hasAssertions();
    const png = await drawHighlight(SAVE, example);
    await expect(pixelOf(png, 109, 3)).resolves.toStrictEqual([255, 194, 26, 255]);
    await expect(pixelOf(png, 109, 39)).resolves.toStrictEqual([0, 0, 0, 0]);
    await expect(pixelOf(png, 0, 0)).resolves.toStrictEqual([0, 0, 0, 0]);
  });

  it("uses the highlight style's colour when the composition has one", { timeout: 5000 }, async () => {
    expect.assertions(1);
    const png = await drawHighlight(SAVE, { ...example, styles: { ...example.styles, highlight: { color: "#2563EB", font: "Inter", size: 1 } } });
    await expect(pixelOf(png, 109, 3)).resolves.toStrictEqual([37, 99, 235, 255]);
  });
});

describe(highlightLayer, () => {
  it("loops the outline for as long as it shows, fades it in and out, and lays it steady on the control: no grow, no pulse", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(highlightLayer(SAVE, 3, example)("v4", "v5")).toBe(
      "[3:v]format=rgba,loop=loop=18:size=1,setpts=N/(30*TB)+4.975/TB,fade=t=in:st=4.975:d=0.2:alpha=1,fade=t=out:st=5.425:d=0.15:alpha=1[v5h];[v4][v5h]overlay=x=1067:y=731:eof_action=pass:format=yuv444[v5]",
    );
  });

  it("fades a long highlight in over 200ms and out over 150ms, once each", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(highlightLayer({ ...SAVE, duration: 2000 }, 3, example)("v4", "v5")).toContain("fade=t=in:st=4.975:d=0.2:alpha=1,fade=t=out:st=6.825:d=0.15:alpha=1[v5h]");
  });
});
