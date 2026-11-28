import { describe, expect, it } from "vitest";
import { drawRipple, rippleLayer } from "#renderers/ripples";
import type { RippleOverlay } from "#renderers/types";
import { decodePng } from "#renderers/png-read";
import { composition as example } from "#formats/examples/add-customer";

const SAVE: RippleOverlay = { at: 5225, duration: 450, kind: "ripple", rect: { height: 96, left: 1128, top: 722, width: 96 } },
  /**
   * One pixel of a drawn ring: red, green, blue and alpha.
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

describe(drawRipple, () => {
  it("draws a thin dark ring just inside its rect, clear in the middle and the corners", { timeout: 5000 }, async () => {
    expect.hasAssertions();
    const png = await drawRipple(SAVE, example);
    // The ring's line, 3px wide, runs 1 to 4 pixels in from the rect's edge.
    await expect(pixelOf(png, 48, 2)).resolves.toStrictEqual([20, 20, 20, 255]);
    await expect(pixelOf(png, 48, 48)).resolves.toStrictEqual([0, 0, 0, 0]);
    await expect(pixelOf(png, 0, 0)).resolves.toStrictEqual([0, 0, 0, 0]);
    await expect(pixelOf(png, 48, 10)).resolves.toStrictEqual([0, 0, 0, 0]);
  });

  it("uses the ripple style's colour when the composition has one", { timeout: 5000 }, async () => {
    expect.assertions(1);
    const png = await drawRipple(SAVE, { ...example, styles: { ...example.styles, ripple: { color: "#FFC21A", font: "Inter", size: 1 } } });
    await expect(pixelOf(png, 48, 2)).resolves.toStrictEqual([255, 194, 26, 255]);
  });
});

describe(rippleLayer, () => {
  it("loops the ring while it shows, spreads it from 15% with an ease-out as it fades from half strength, and centres it on the click", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(rippleLayer(SAVE, 3, example)("v4", "v5")).toBe(
      "[3:v]format=rgba,loop=loop=14:size=1,setpts=N/(30*TB)+5.225/TB,colorchannelmixer=aa=0.5,fade=t=out:st=5.225:d=0.45:alpha=1,scale=w='max(2,round(iw*(0.15+0.85*(1-pow(1-clip((t-5.225)/0.45,0,1),3)))))':h='max(2,round(ih*(0.15+0.85*(1-pow(1-clip((t-5.225)/0.45,0,1),3)))))':eval=frame[v5r];[v4][v5r]overlay=x='1176-overlay_w/2':y='770-overlay_h/2':eof_action=pass:format=yuv444[v5]",
    );
  });
});
