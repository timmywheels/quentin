import { describe, expect, it } from "vitest";
import { waypoints } from "#adapters/browser-act";

describe(waypoints, () => {
  it("glides to the target and ends exactly on it", () => {
    expect.assertions(2);
    const points = waypoints({ left: 0, top: 0 }, { left: 300, top: 400 });
    expect(points).toHaveLength(17);
    expect(points.at(-1)).toStrictEqual({ left: 300, top: 400 });
  }, 1000);

  it("starts slowly, speeds up and slows down again", () => {
    expect.assertions(1);
    /* Strides of 18, 42, 42 and 18 pixels. */
    expect(waypoints({ left: 0, top: 0 }, { left: 120, top: 0 }).map((point) => Math.round(point.left))).toStrictEqual([18, 60, 102, 120]);
  }, 1000);

  it("caps a long glide at half a second of frames", () => {
    expect.assertions(1);
    expect(waypoints({ left: 0, top: 0 }, { left: 5000, top: 5000 })).toHaveLength(30);
  }, 1000);

  it("still moves once when the target is under the mouse", () => {
    expect.assertions(1);
    expect(waypoints({ left: 10, top: 20 }, { left: 10, top: 20 })).toStrictEqual([{ left: 10, top: 20 }]);
  }, 1000);
});
