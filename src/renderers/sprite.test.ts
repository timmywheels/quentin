import { cursorScale, cursorSprite, drawCursor } from "#renderers/sprite";
import { describe, expect, it } from "vitest";
import { inflate } from "node:zlib";
import { promisify } from "node:util";

const expand = promisify(inflate),
  landscape = { fps: 30, height: 1080, width: 1920 },
  /**
   * Reads back the RGBA pixel at a point of a PNG that encodePng wrote (one IDAT, no filters).
   * @param {Uint8Array} file - The PNG.
   * @param {number} left - The column.
   * @param {number} top - The row.
   * @returns {Promise<number[]>} Red, green, blue and alpha.
   */
  pixelAt = async (file: Uint8Array, left: number, top: number): Promise<number[]> => {
    const png = Buffer.from(file),
      width = png.readUInt32BE(16),
      rows = await expand(png.subarray(41, 41 + png.readUInt32BE(33))),
      start = top * (width * 4 + 1) + 1 + left * 4;
    return [...rows.subarray(start, start + 4)];
  };

describe(cursorScale, () => {
  it("sizes the cursor by the canvas's shorter side, and smaller while pressed", () => {
    expect.assertions(3);
    expect(cursorScale(landscape, false)).toBeCloseTo(1.837, 3);
    expect(cursorScale({ fps: 30, height: 1920, width: 1080 }, false)).toBeCloseTo(1.837, 3);
    expect(cursorScale(landscape, true)).toBeCloseTo(1.47, 2);
  }, 1000);
});

describe(cursorSprite, () => {
  it("leaves room around the arrow for its shadow, with the tip inside that margin", () => {
    expect.assertions(1);
    expect(cursorSprite(2)).toStrictEqual({ height: 51, tip: { left: 6, top: 6 }, width: 37 });
  }, 1000);
});

describe(drawCursor, () => {
  it("draws a white arrow with a dark edge on a clear background, at the size cursorSprite gives", async () => {
    expect.assertions(5);
    const png = Buffer.from(await drawCursor(2));
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toStrictEqual([37, 51]);
    // Three units right of the tip's line and nine down is inside the arrow, well clear of its edge.
    await expect(pixelAt(png, 6 + 6, 6 + 18)).resolves.toStrictEqual([255, 255, 255, 255]);
    // Just inside the left edge, below the tip: the dark outline.
    await expect(pixelAt(png, 6, 6 + 10)).resolves.toStrictEqual([0, 0, 0, 255]);
    // Top right corner: nothing drawn.
    await expect(pixelAt(png, 36, 0)).resolves.toStrictEqual([0, 0, 0, 0]);
    // Below and right of the arrow's wing: only the soft shadow, partly see-through.
    await expect(pixelAt(png, 6 + 25, 6 + 26).then((pixel) => pixel[3])).resolves.toBeGreaterThan(0);
  }, 5000);
});
