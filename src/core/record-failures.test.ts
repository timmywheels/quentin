import { ADD, SAVE, customers, recordWith, scenario, summary } from "#core/record.fixture";
import { describe, expect, it } from "vitest";
import { fakeDirector, fakeJudge, fakeSurface } from "#core/run-fixture";
import type { Action } from "#formats/timeline";
import type { Decision } from "#contracts/plugins";

const ADD_THEN_SAVE: Decision[] = [
    { action: ADD, by: { kind: "human" }, kind: "act", why: "open the form" },
    { action: SAVE, by: { kind: "human" }, kind: "act", why: "save" },
  ],
  DONE: Decision = { evidence: "Omar is listed", kind: "done" },
  /**
   * The decision a director makes on a turn: add, then save, then done.
   * @param {unknown} _turn - The turn, unread.
   * @param {number} index - Which turn.
   * @returns {Decision} The decision.
   */
  addThenSave = (_turn: unknown, index: number): Decision => ADD_THEN_SAVE[index] ?? DONE,
  /**
   * Fails the add button with a two-line error.
   * @param {Action} action - The action.
   * @returns {string | null} The error, for the add button.
   */
  coveredAdd = (action: Action): string | null => {
    if (action === ADD) {
      return "Add customer is covered\n    at click (surface.ts:1)";
    }
    return null;
  };

describe("record: a failed action", () => {
  it("records a director's action that throws with the first line of its error, and goes on", { timeout: 5000 }, async () => {
    expect.assertions(2);
    const fake = fakeSurface({ fails: coveredAdd, shows: customers }),
      logged: string[] = [],
      timeline = await recordWith({ director: fakeDirector(addThenSave) }, fake, logged);
    expect(summary(timeline.events).map(({ error, ok }) => [ok, error])).toStrictEqual([[false, "Add customer is covered"], [true, null]]);
    expect(logged).toContain('Couldn\'t click button "Add customer": Add customer is covered');
  });

  it("gets the run stuck at a scripted step that fails, with a note saying which, and skips the steps after it", { timeout: 5000 }, async () => {
    expect.assertions(2);
    const fake = fakeSurface({ fails: coveredAdd, shows: customers }),
      shown: Parameters<typeof fakeJudge>[1] = [],
      timeline = await recordWith({ judge: fakeJudge(() => ({ outcome: { probability: 0.9, value: true } }), shown), scenario: { ...scenario, steps: [{ do: ADD, why: "open the form" }, { do: SAVE, why: "save" }] } }, fake);
    expect(fake.performed).toStrictEqual([]);
    expect([summary(timeline.events).map(({ ok }) => ok), timeline.events.at(-1), timeline.result, shown]).toStrictEqual([
      [false],
      { kind: "note", start: 150, text: 'Stopped: the scripted step to open the form failed. Couldn\'t click button "Add customer": Add customer is covered' },
      { reached: false },
      [],
    ]);
  });
});
