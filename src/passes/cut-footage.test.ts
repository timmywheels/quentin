import { describe, expect, it } from "vitest";
import { endOf, keptActions, merge, playClips, withHolds } from "#passes/cut-footage";
import type { ActionEvent } from "#formats/timeline";
import { timeline } from "#formats/examples/add-customer";

/**
 * A click that worked, between two moments of the footage.
 * @param {number} start - When it started.
 * @param {number} end - When it ended.
 * @returns {ActionEvent} The action.
 */
const click = (start: number, end: number): ActionEvent => ({
  action: { kind: "click", target: { name: "Save", role: "button" } },
  before: "form",
  by: { kind: "script" },
  end,
  id: `click-${String(start)}`,
  kind: "action",
  ok: true,
  start,
  why: "save",
});

describe(merge, () => {
  it("joins spans that overlap or touch, in order, and keeps the rest apart", () => {
    expect.assertions(1);
    const spans = [
      { from: 12, to: 20 },
      { from: 0, to: 5 },
      { from: 5, to: 8 },
      { from: 3, to: 6 },
    ];
    expect(merge(spans)).toStrictEqual([
      { from: 0, to: 8 },
      { from: 12, to: 20 },
    ]);
  }, 1000);
});

describe(playClips, () => {
  it("starts the lead-in at the start of the footage when the first action comes sooner", () => {
    expect.assertions(1);
    expect(playClips([click(300, 900)], 2, { from: 0, to: 5000 })).toStrictEqual([{ at: 0, from: 0, to: 2400 }]);
  }, 1000);

  it("never starts the lead-in before the first screen was ready", () => {
    expect.assertions(1);
    expect(playClips([click(600, 900)], 2, { from: 300, to: 5000 })).toStrictEqual([{ at: 0, from: 300, to: 2400 }]);
  }, 1000);

  it("speeds up only the example's two long typing actions", () => {
    expect.assertions(1);
    expect(playClips(keptActions(timeline), 2, { from: 0, to: timeline.end }).map((clip) => "rate" in clip)).toStrictEqual([false, false, true, false, true, false]);
  }, 1000);

  it("cuts the tail short where the recording stopped", () => {
    expect.assertions(1);
    expect(playClips([click(300, 900)], 2, { from: 0, to: 1500 })).toStrictEqual([{ at: 0, from: 0, to: 1500 }]);
  }, 1000);

  it("never plays an action past the end of the recording, even one the surface timed after it", () => {
    expect.assertions(1);
    expect(playClips([click(1000, 1400), click(3000, 3600)], 2, { from: 0, to: 3200 })).toStrictEqual([
      { at: 0, from: 200, to: 1400 },
      { at: 1200, from: 2750, to: 3200 },
    ]);
  }, 1000);
});

describe(withHolds, () => {
  it("holds a frame from just before a hold's moment, at that frame's own moment, and holds the last frame at the end", () => {
    expect.assertions(2);
    const video = withHolds(
      [{ at: 0, from: 1000, rate: 2, to: 2000 }],
      [
        { at: 100, duration: 50 },
        { at: 500, duration: 300 },
      ],
    );
    // 120ms of footage before 1200 is 60ms of this double-speed film: the hold goes at 40, and the footage plays on from its frame.
    expect(video).toStrictEqual([
      { at: 0, from: 1000, rate: 2, to: 1080 },
      { at: 40, duration: 50, hold: 1080 },
      { at: 90, from: 1080, rate: 2, to: 2000 },
      { at: 550, duration: 300, hold: 2000 },
    ]);
    expect(endOf(video)).toBe(850);
  }, 1000);

  it("puts a hold at a clip's start before that clip, without splitting anything", () => {
    expect.assertions(1);
    const plays = [
      { at: 0, from: 0, to: 400 },
      { at: 400, from: 900, to: 1000 },
    ];
    expect(withHolds(plays, [{ at: 400, duration: 200 }])).toStrictEqual([
      { at: 0, from: 0, to: 400 },
      { at: 400, duration: 200, hold: 900 },
      { at: 600, from: 900, to: 1000 },
    ]);
  }, 1000);

  it("holds a frame from before a change of speed, since that footage runs on unbroken, and plays on from it", () => {
    expect.assertions(1);
    const plays = [
      { at: 0, from: 1000, to: 1200 },
      { at: 200, from: 1200, rate: 2, to: 2000 },
    ];
    expect(withHolds(plays, [{ at: 200, duration: 300 }])).toStrictEqual([
      { at: 0, from: 1000, to: 1080 },
      { at: 80, duration: 300, hold: 1080 },
      { at: 380, from: 1080, to: 1200 },
      { at: 500, from: 1200, rate: 2, to: 2000 },
    ]);
  }, 1000);
});

describe(endOf, () => {
  it("is the film's start when there are no clips", () => {
    expect.assertions(1);
    expect(endOf([])).toBe(0);
  }, 1000);
});
