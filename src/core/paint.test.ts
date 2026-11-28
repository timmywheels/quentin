import { CLEAR, coverage, distanceTo, mix, over, paint, roundedMask } from "#core/paint";
import { describe, expect, it } from "vitest";
import type { Rgba } from "#core/colour";
import type { RoundedBox } from "#core/paint";

const BLUE = { alpha: 255, blue: 255, green: 0, red: 0 },
  BOX: RoundedBox = { corners: "all", radius: 10, rect: { height: 40, left: 0, top: 0, width: 100 } },
  RED = { alpha: 255, blue: 0, green: 0, red: 255 },
  /**
   * Red on the left half of a two-pixel image, blue on the right.
   * @param {number} left - A point's left.
   * @returns {Rgba} Its colour.
   */
  halves = (left: number): Rgba => [RED, BLUE][Math.floor(left)] ?? CLEAR;

describe(distanceTo, () => {
  it("is negative inside a box, zero on its edge and positive outside, measured round its corners", { timeout: 1000 }, () => {
    expect.hasAssertions();
    expect(distanceTo(BOX, 50, 20)).toBe(-20);
    expect(distanceTo(BOX, 50, 0)).toBe(0);
    expect(distanceTo(BOX, 50, -5)).toBe(5);
    // The corner's centre is 10, 10 from the box's: a point at 0, 0 is 10√2 from it, so 4.14 outside.
    expect(distanceTo(BOX, 0, 0)).toBeCloseTo(4.142, 3);
  });

  it("rounds only the corners asked for", { timeout: 1000 }, () => {
    expect.assertions(2);
    expect(distanceTo({ ...BOX, corners: "bottom" }, 0, 0)).toBe(0);
    expect(distanceTo({ ...BOX, corners: "bottom" }, 0, 40)).toBeCloseTo(4.142, 3);
  });
});

describe(coverage, () => {
  it("covers a pixel whose middle is half a pixel inside, half covers one on the edge, and none outside", { timeout: 1000 }, () => {
    expect.hasAssertions();
    expect(coverage(-0.5)).toBe(1);
    expect(coverage(0)).toBe(0.5);
    expect(coverage(0.5)).toBe(0);
  });
});

describe("over and mix", () => {
  it("lays a colour over another by how much it covers, and over nothing it keeps its own colour", { timeout: 1000 }, () => {
    expect.hasAssertions();
    expect(over(RED, BLUE, 1)).toStrictEqual(BLUE);
    expect(over(RED, BLUE, 0.5)).toStrictEqual({ alpha: 255, blue: 127.5, green: 0, red: 127.5 });
    expect(over(CLEAR, BLUE, 0.5)).toStrictEqual({ alpha: 127.5, blue: 255, green: 0, red: 0 });
  });

  it("mixes part of the way from one colour to another", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(mix(RED, BLUE, 0.25)).toStrictEqual({ alpha: 255, blue: 63.75, green: 0, red: 191.25 });
  });
});

describe("paint and roundedMask", () => {
  it("paints each pixel the colour of its middle", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect([...paint({ height: 1, width: 2 }, (left) => halves(left))]).toStrictEqual([255, 0, 0, 255, 0, 0, 255, 255]);
  });

  it("masks a box white inside its rounded corners and black outside, softly at the curve", { timeout: 1000 }, () => {
    expect.hasAssertions();
    const mask = roundedMask({ height: 40, width: 100 }, { corners: "bottom", radius: 10 });
    expect([mask[0], mask[50 + 20 * 100]]).toStrictEqual([255, 255]);
    expect(mask[39 * 100]).toBe(0);
    expect(mask[99 + 39 * 100]).toBe(0);
    // A pixel the curve crosses is partly covered.
    expect([Number(mask[2 + 36 * 100]) > 0, Number(mask[2 + 36 * 100]) < 255]).toStrictEqual([true, true]);
  });
});
