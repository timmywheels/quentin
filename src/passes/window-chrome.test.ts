import { chromeOf, drawWindow, windowFrame } from "#passes/window-chrome";
import { describe, expect, it } from "vitest";
import type { Canvas } from "#formats/composition";
import type { Pixels } from "#core/png";
import { decodePng } from "#renderers/png-read";

const BLACK = [0, 0, 0, 255],
  CANVAS: Canvas = { fps: 30, height: 1080, width: 1920 },
  CHANNELS = { grey: 1, rgba: 4 },
  /* The example's 1440×900 footage fitted into the plain preset's window frame. */
  FOOTAGE = { height: 818, left: 306, top: 86, width: 1309 },
  SHADOWED = [162, 171, 206, 255],
  WHITE = [255, 255, 255, 255],
  /**
   * One pixel of an image: its channels.
   * @param {Pixels} image - The decoded image.
   * @param {number} left - The pixel's column.
   * @param {number} top - Its row.
   * @returns {number[]} Its channels.
   */
  pixelOf = (image: Pixels, left: number, top: number): number[] => {
    const size = CHANNELS[image.format],
      at = (top * image.width + left) * size;
    return [...image.pixels.subarray(at, at + size)];
  };

describe(windowFrame, () => {
  it("leaves a margin round the window and the title bar's height above the footage", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(windowFrame({ height: 930, left: 0, top: 0, width: 1920 }, CANVAS)).toStrictEqual({ height: 818, left: 48, top: 86, width: 1824 });
  });
});

describe(chromeOf, () => {
  it("puts the bar on top of the footage, the three buttons at its left and the address pill in its middle", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(chromeOf(FOOTAGE, CANVAS)).toStrictEqual({
      bar: { height: 46, left: 306, top: 40, width: 1309 },
      buttons: [
        { left: 328, top: 63 },
        { left: 348, top: 63 },
        { left: 368, top: 63 },
      ],
      pill: { height: 28, left: 660, top: 49, width: 602 },
      window: { height: 864, left: 306, top: 40, width: 1309 },
    });
  });

  it("asks for room when the footage leaves none for the bar", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(() => chromeOf({ ...FOOTAGE, top: 0 }, CANVAS)).toThrow("The browser window needs room above the footage for its title bar");
  });
});

describe(drawWindow, () => {
  it("draws the background, the bar and its buttons, and the window's shadow tinted by the background", { timeout: 20_000 }, async () => {
    expect.hasAssertions();
    const drawn = await drawWindow(chromeOf(FOOTAGE, CANVAS), CANVAS, "#C7D2FE"),
      backdrop = await decodePng(drawn.backdrop);
    expect(pixelOf(backdrop, 10, 10)).toStrictEqual([199, 210, 254, 255]);
    expect(pixelOf(backdrop, 1000, 45)).toStrictEqual([246, 246, 246, 255]);
    expect(pixelOf(backdrop, 328, 63)).toStrictEqual([255, 95, 87, 255]);
    // Just below the window's bottom edge, a dark blue, not a grey.
    expect(pixelOf(backdrop, 960, 910)).toStrictEqual(SHADOWED);
  });

  it("rounds only the footage's bottom corners, to meet the window's", { timeout: 20_000 }, async () => {
    expect.assertions(2);
    const drawn = await drawWindow(chromeOf(FOOTAGE, CANVAS), CANVAS, "#C7D2FE"),
      mask = await decodePng(drawn.mask);
    expect([pixelOf(mask, 0, 0), pixelOf(mask, 650, 400)]).toStrictEqual([WHITE, WHITE]);
    expect(pixelOf(mask, 0, FOOTAGE.height - 1)).toStrictEqual(BLACK);
  });
});
