import { describe, expect, it } from "vitest";
import { deviceOf, drawPhone, screenRadius } from "#passes/phone-device";
import type { Canvas } from "#formats/composition";
import type { Pixels } from "#core/png";
import { decodePng } from "#renderers/png-read";

const CANVAS: Canvas = { fps: 30, height: 1080, width: 1920 },
  RGBA = 4,
  /* The phone stage's screen: an iPhone's shape, 960 tall. */
  SCREEN = { height: 960, left: 240, top: 60, width: 442 },
  /**
   * One pixel of an image: its channels.
   * @param {Pixels} image - The decoded image.
   * @param {number} left - The pixel's column.
   * @param {number} top - Its row.
   * @returns {number[]} Its channels.
   */
  pixelOf = (image: Pixels, left: number, top: number): number[] => {
    const at = (top * image.width + left) * RGBA;
    return [...image.pixels.subarray(at, at + RGBA)];
  };

describe(deviceOf, () => {
  it("puts a 16px bezel round the screen, following its corners, with the buttons standing out from its sides", { timeout: 1000 }, () => {
    expect.hasAssertions();
    const device = deviceOf(SCREEN, CANVAS);
    expect(screenRadius(SCREEN)).toBe(53);
    expect(device.body).toStrictEqual({ corners: "all", radius: 69, rect: { height: 992, left: 224, top: 44, width: 474 } });
    expect(device.glass).toStrictEqual({ corners: "all", radius: 66, rect: { height: 986, left: 227, top: 47, width: 468 } });
    // The action button and two volume buttons on the left, the side button on the right.
    expect(device.buttons.map((button) => [button.rect.left, button.rect.top, button.rect.height])).toStrictEqual([
      [221, 228, 55],
      [221, 317, 99],
      [221, 441, 99],
      [693, 342, 149],
    ]);
  });

  it("asks for room when the frame would leave the canvas", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(() => deviceOf({ ...SCREEN, top: 4 }, CANVAS)).toThrow("The phone's frame needs room around the screen on the canvas");
  });
});

describe(drawPhone, () => {
  it("draws the background, the metal rail, the black bezel, the buttons and a shadow tinted by the background", { timeout: 20_000 }, async () => {
    expect.hasAssertions();
    const drawn = await decodePng(await drawPhone(CANVAS, SCREEN, "#C7D2FE"));
    expect(pixelOf(drawn, 1500, 500)).toStrictEqual([199, 210, 254, 255]);
    expect(pixelOf(drawn, 226, 540)).toStrictEqual([42, 42, 45, 255]);
    expect(pixelOf(drawn, 232, 540)).toStrictEqual([6, 6, 7, 255]);
    expect(pixelOf(drawn, 222, 360)).toStrictEqual([56, 56, 60, 255]);
    // Just below the phone, a dark blue, not a grey.
    expect(pixelOf(drawn, 461, 1045)).toStrictEqual([156, 165, 199, 255]);
  });
});
