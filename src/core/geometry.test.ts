import { centre, fit as fitFrame, placement, toCanvasPoint, toCanvasRect } from "#core/geometry";
import { describe, expect, it } from "vitest";
import { timeline } from "#formats/examples/add-customer";

/* The example's 1440×900 browser on a 1920×1080 canvas: 1.2×, 96 pixels in from the left. */
const canvas = { height: 1080, left: 0, top: 0, width: 1920 },
  { viewport } = timeline.surface,
  frame = { height: 1080, left: 96, top: 0, width: 1728 };

describe("fit", () => {
  it("scales a wide viewport to the box's height and centres it across", () => {
    expect.assertions(1);
    expect(fitFrame(viewport, canvas)).toStrictEqual(frame);
  }, 1000);

  it("scales a tall phone screen to the box's height inside a box that is not at the origin", () => {
    expect.assertions(1);
    // 393×852 at 600/852 is 276.8 wide, rounded to 277; (800 - 277) / 2 = 261.5 rounds to 262.
    expect(fitFrame({ height: 852, width: 393 }, { height: 600, left: 100, top: 50, width: 800 })).toStrictEqual({
      height: 600,
      left: 362,
      top: 50,
      width: 277,
    });
  }, 1000);

  it("scales to the box's width when the box is the taller shape", () => {
    expect.assertions(1);
    expect(fitFrame(viewport, { height: 1920, left: 0, top: 0, width: 1080 })).toStrictEqual({ height: 675, left: 0, top: 623, width: 1080 });
  }, 1000);
});

describe(placement, () => {
  it("is the frame's offset and the viewport's scale into it", () => {
    expect.assertions(1);
    expect(placement(viewport, frame)).toStrictEqual({ left: 96, scale: 1.2, top: 0 });
  }, 1000);
});

describe("toCanvasPoint and toCanvasRect", () => {
  it("put the example's pointer where the example composition draws the cursor", () => {
    expect.assertions(1);
    expect(toCanvasPoint({ left: 1320, top: 116 }, placement(viewport, frame))).toStrictEqual({ left: 1680, top: 139 });
  }, 1000);

  it("scale a control's box and move it into the frame, in whole pixels", () => {
    expect.assertions(1);
    const save = { height: 44, left: 840, top: 620, width: 120 };
    expect(toCanvasRect(save, placement(viewport, frame))).toStrictEqual({ height: 53, left: 1104, top: 744, width: 144 });
  }, 1000);
});

describe(centre, () => {
  it("is the middle of a box, not rounded", () => {
    expect.assertions(1);
    expect(centre({ height: 5, left: 10, top: 20, width: 7 })).toStrictEqual({ left: 13.5, top: 22.5 });
  }, 1000);
});
