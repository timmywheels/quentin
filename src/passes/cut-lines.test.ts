import { describe, expect, it } from "vitest";
import { endOf, keptActions, playClips } from "#passes/cut-footage";
import { placeScript, readingMs } from "#passes/cut-lines";
import { script, timeline } from "#formats/examples/add-customer";

const actions = keptActions(timeline),
  plays = playClips(actions, 2, { from: 0, to: timeline.end }),
  footage = { end: endOf(plays), kept: actions, plays };

describe(placeScript, () => {
  it("leads an action with its first line and lets a second follow it, under one chapter, holding only before the action and at the end", () => {
    expect.assertions(3);
    const twice: typeof script = {
        ...script,
        lines: [
          { anchor: { action: "a4" }, text: "Save it." },
          { anchor: { action: "a4" }, text: "That adds him to your list." },
        ],
      },
      { captions, chapters, holds } = placeScript(twice, timeline, footage);
    /*
     * A4 is due at 3650; its first line waits for a3 to finish (3400) and reads for 2200ms, so
     * the picture holds before a4 until 300ms before that line ends. The second line follows
     * a breath later and runs to 8300; the footage, held, ends at 7600, so the end holds 700ms.
     */
    expect(captions.map(({ at }) => at)).toStrictEqual([3400, 5850]);
    expect(chapters).toStrictEqual([{ at: 3400, title: "Save the new customer" }]);
    expect(holds).toStrictEqual([
      { at: 3650, duration: 1650 },
      { at: 5950, duration: 700 },
    ]);
  }, 1000);

  it("places lines in the order the film reaches them, whatever order the script lists them in", () => {
    expect.assertions(1);
    const shuffled: typeof script = { ...script, lines: script.lines.toReversed() },
      { captions } = placeScript(shuffled, timeline, footage);
    expect(captions.map(({ text }) => text)).toStrictEqual(script.lines.map(({ text }) => text));
  }, 1000);
});

describe(readingMs, () => {
  it("allows about a third of a second a word, and never less than 2.2 seconds", () => {
    expect.assertions(2);
    expect(readingMs("Hi.")).toBe(2200);
    expect(readingMs("one two three four five six seven eight nine ten")).toBe(3300);
  }, 1000);
});
