import { describe, expect, it } from "vitest";
import type { ActionEvent } from "#formats/timeline";
import type { Cue } from "#passes/cut-place";
import { actionsOf } from "#formats/events";
import { place } from "#passes/cut-place";
import { timeline } from "#formats/examples/add-customer";

const [first, second] = actionsOf(timeline),
  /**
   * A line on an action, due at a moment.
   * @param {ActionEvent | undefined} action - The action it is on.
   * @param {{ due: number; ms: number; ready?: number }} timing - When it is due, how long it takes, and the earliest it may start.
   * @returns {Cue} The cue.
   */
  cue = (action: ActionEvent | undefined, timing: { due: number; ms: number; ready?: number }): Cue => ({
    action: action ?? null,
    due: timing.due,
    line: { anchor: { action: action?.id ?? "a1" }, text: "A line." },
    ms: timing.ms,
    ready: timing.ready ?? 0,
  }),
  /**
   * The closing line, due at a moment.
   * @param {{ due: number; ms: number }} timing - When it is due and how long it takes.
   * @returns {Cue} The cue.
   */
  closing = (timing: { due: number; ms: number }): Cue => ({ action: null, due: timing.due, line: { anchor: "close", text: "That's it." }, ms: timing.ms, ready: 0 });

describe(place, () => {
  it("starts a line early enough that its action starts 300ms before the line ends, holding nothing", () => {
    expect.assertions(2);
    const { holds, placed } = place([cue(first, { due: 5000, ms: 2000 })]);
    expect(placed.map(({ at }) => at)).toStrictEqual([3300]);
    expect(holds).toStrictEqual([]);
  }, 1000);

  it("starts a line no earlier than the action before its own has played out, holding the picture before its action", () => {
    expect.assertions(2);
    const { holds, placed } = place([cue(first, { due: 1000, ms: 2000, ready: 800 })]);
    expect(placed.map(({ at }) => at)).toStrictEqual([800]);
    expect(holds).toStrictEqual([{ at: 1000, duration: 1500 }]);
  }, 1000);

  it("starts a line a breath after the one before, holding before its own action so it still lands near the line's end", () => {
    expect.assertions(2);
    const { holds, placed } = place([cue(first, { due: 1000, ms: 1000 }), cue(second, { due: 1500, ms: 1000, ready: 1200 })]);
    expect(placed.map(({ at }) => at)).toStrictEqual([300, 1550]);
    expect(holds).toStrictEqual([{ at: 1500, duration: 750 }]);
  }, 1000);

  it("starts a line shorter than the landing time with its action", () => {
    expect.assertions(2);
    const { holds, placed } = place([cue(first, { due: 1000, ms: 200 })]);
    expect(placed.map(({ at }) => at)).toStrictEqual([1000]);
    expect(holds).toStrictEqual([]);
  }, 1000);

  it("lets a second line on the same action follow it, never holding the picture after the action", () => {
    expect.assertions(2);
    const { holds, placed } = place([cue(first, { due: 1000, ms: 1000 }), cue(first, { due: 1000, ms: 3000 })]);
    expect(placed.map(({ at }) => at)).toStrictEqual([300, 1550]);
    expect(holds).toStrictEqual([]);
  }, 1000);

  it("holds the last screen for a closing line until the line before has been said", () => {
    expect.assertions(2);
    const { holds, placed } = place([cue(first, { due: 1900, ms: 3000 }), closing({ due: 2000, ms: 1000 })]);
    expect(placed.map(({ at }) => at)).toStrictEqual([0, 3250]);
    expect(holds).toStrictEqual([
      { at: 1900, duration: 800 },
      { at: 2000, duration: 450 },
    ]);
  }, 1000);
});
