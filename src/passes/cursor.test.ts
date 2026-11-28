import { cutBuild, cutFilm, runPass } from "#passes/look-fixture";
import { describe, expect, it } from "vitest";
import type { ActionEvent } from "#formats/timeline";
import type { Build } from "#contracts/plugins";
import type { CursorKey } from "#formats/composition";
import { cursor } from "#passes/cursor";
import { timeline } from "#formats/examples/add-customer";

/**
 * The cursor keys the pass makes.
 * @param {Build} build - The build to draw on.
 * @returns {Promise<CursorKey[]>} Its keys.
 */
const keysOf = async (build: Build): Promise<CursorKey[]> => {
    const made = await runPass(cursor(), build);
    return made.composition?.cursor ?? [];
  },
  /**
   * A click on the Save button at a moment of the footage.
   * @param {string} id - The action's id.
   * @param {number} start - When it starts, on the footage's clock.
   * @returns {ActionEvent} The action.
   */
  click = (id: string, start: number): ActionEvent => ({
    action: { kind: "click", target: { name: "Save", role: "button" } },
    before: "filled",
    by: { kind: "script" },
    end: start + 50,
    id,
    kind: "action",
    ok: true,
    pointer: { left: 900, top: 642 },
    start,
    why: "save",
  });

describe(cursor, () => {
  it("rests in the middle of the footage, glides to each pointer just before the action, and presses on clicks", async () => {
    expect.assertions(1);
    await expect(keysOf(cutBuild)).resolves.toStrictEqual([
      { at: 0, left: 960, top: 540 },
      // The first glide would leave at the film's start, where the cursor already rests.
      { at: 600, left: 1680, top: 139 },
      { at: 800, down: true, left: 1680, top: 139 },
      { at: 950, left: 1680, top: 139 },
      { at: 1300, left: 1680, top: 139 },
      { at: 1900, left: 960, top: 290 },
      // Typing glides to the field without a press.
      { at: 2525, left: 960, top: 290 },
      { at: 3125, left: 960, top: 386 },
      { at: 4425, left: 960, top: 386 },
      { at: 5025, left: 1176, top: 770 },
      { at: 5225, down: true, left: 1176, top: 770 },
      { at: 5375, left: 1176, top: 770 },
    ]);
  }, 5000);

  it("leaves out failed actions and keeps every key a frame after the one before", async () => {
    expect.assertions(2);
    const failed = { ...click("x1", 110), ok: false, pointer: { left: 0, top: 0 } },
      keys = await keysOf({
        composition: { ...cutFilm, video: [{ at: 0, from: 0, to: 1000 }] },
        timeline: { ...timeline, events: [click("c1", 100), failed, click("c2", 120)] },
      }),
      times = keys.map((key) => key.at),
      gaps = times.slice(1).map((at, index) => at - Number(times[index]));
    expect(keys.map((key) => key.left)).not.toContain(96);
    expect(gaps.filter((gap) => gap < 33)).toStrictEqual([]);
  }, 5000);

  it("asks for the cut first", async () => {
    expect.assertions(1);
    await expect(runPass(cursor(), { timeline })).rejects.toThrow("Run the cut pass first.");
  }, 5000);

  it("is keyed by its options, of which it has none", () => {
    expect.assertions(1);
    expect(cursor().settings).toStrictEqual({});
  }, 1000);
});
