import type { Answers, Judge, Questions } from "#contracts/models";
import type { Control, Timeline } from "#formats/timeline";
import { cutBuild, onBench, overlaysOf } from "#passes/look-fixture";
import { describe, expect, it } from "vitest";
import { redact } from "#passes/redact";
import { timeline } from "#formats/examples/add-customer";

/** Where the example's fields are on the canvas. */
const NAME = { height: 53, left: 672, top: 264, width: 576 },
  PHONE = { height: 53, left: 672, top: 360, width: 576 },
  /* The Phone field lower down while the name is typed, as a page that reflows does. */
  MOVED_PHONE = { height: 53, left: 672, top: 456, width: 576 },
  /**
   * A control moved 80 pixels down when it is the one named.
   * @param {Control} control - A control.
   * @param {string} name - The control to move.
   * @returns {Control} The control, moved when it is that one.
   */
  lowered = (control: Control, name: string): Control => {
    if (control.name !== name) {
      return control;
    }
    return { ...control, rect: { ...control.rect, top: control.rect.top + 80 } };
  },
  /**
   * The example timeline with one screen changed.
   * @param {string} id - The screen.
   * @param {(screen: Timeline["screens"][string]) => Timeline["screens"][string]} change - What to change on it.
   * @returns {Timeline} The timeline.
   */
  withScreen = (id: string, change: (screen: Timeline["screens"][string]) => Timeline["screens"][string]): Timeline => {
    const screen = timeline.screens[id];
    if (!screen) {
      throw new Error(`The example has no screen ${id}.`);
    }
    return { ...timeline, screens: { ...timeline.screens, [id]: change(screen) } };
  },
  /**
   * A judge that says how likely each control is to show personal data, by the control's
   * name in the question, and keeps every state it was shown.
   * @param {Record<string, number>} personal - Control name to probability; others 0.1.
   * @param {unknown[]} shown - Where the states it is shown go.
   * @returns {Judge} The judge.
   */
  judgeSaying = (personal: Record<string, number>, shown: unknown[]): Judge => ({
    judge: async <Asked extends Questions>(state: Record<string, unknown>, questions: Asked): Promise<Answers<Asked>> => {
      shown.push(state);
      const entries = Object.entries(questions).map(([key, question]) => {
          const probability = Object.entries(personal).find(([name]) => question.ask.includes(`"${name}"`))?.[1] ?? 0.1;
          return [key, { probability, value: probability > 0.5 }];
        }),
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Every question here is yes or no, which TypeScript can't follow through the map.
        answers = await Promise.resolve(Object.fromEntries(entries) as Answers<Asked>);
      return answers;
    },
    model: "fake",
  });

describe("redact by pattern", () => {
  it("blurs a control whose name matches, from the click that brings its screen to the end of the film", async () => {
    expect.assertions(1);
    // Phone is on the form, named and filled screens back to back: one overlay, from a1's click (800), which opens the form.
    await expect(overlaysOf(redact({ match: [/phone/iu] }))).resolves.toStrictEqual([{ at: 800, duration: 6725, kind: "redact", rect: PHONE }]);
  }, 5000);

});

describe("redact across screen changes", () => {
  it("keeps both screens' blurs up while an action moves a field, so no frame shows it", async () => {
    expect.assertions(1);
    const moved = withScreen("named", (screen) => ({ ...screen, controls: screen.controls.map((control) => lowered(control, "Phone")) }));
    // The form's blur lasts until a2 settles (3200); the moved one is up from a2's start (2100) until a3 settles (4075).
    await expect(overlaysOf(redact({ match: [/phone/iu] }), { ...cutBuild, timeline: moved })).resolves.toStrictEqual([
      { at: 800, duration: 2400, kind: "redact", rect: PHONE },
      { at: 2100, duration: 1975, kind: "redact", rect: MOVED_PHONE },
      { at: 3325, duration: 4200, kind: "redact", rect: PHONE },
    ]);
  }, 5000);

  it("says when a matched typed value shows as text outside any control, which it can't blur", async () => {
    expect.assertions(2);
    const listed = withScreen("filled", (screen) => ({ ...screen, text: `${screen.text}\n- cell "Omar 555-0100"` })),
      logged = await onBench(async (bench) => {
        await redact({ match: [/555/u] }).run({ ...cutBuild, timeline: listed }, bench.context);
        await redact({ match: [/555/u] }).run(cutBuild, bench.context);
        return bench.logged;
      });
    expect(logged).toStrictEqual(['redact: "555-0100" shows as text on /customers/new, outside any control, so it isn\'t blurred there.']);
    expect(logged).toHaveLength(1);
  }, 5000);

  it("blurs a field once matching text is typed into it, with a global pattern reused safely", async () => {
    expect.assertions(1);
    await expect(overlaysOf(redact({ match: [/555/gu, /Omar/gu] }))).resolves.toStrictEqual([
      { at: 800, duration: 6725, kind: "redact", rect: NAME },
      { at: 2100, duration: 5425, kind: "redact", rect: PHONE },
    ]);
  }, 5000);

  it("blurs nothing when nothing matches", async () => {
    expect.assertions(1);
    await expect(overlaysOf(redact({ match: [/email/iu] }))).resolves.toStrictEqual([]);
  }, 5000);

  it("asks for the cut first", async () => {
    expect.assertions(1);
    await expect(overlaysOf(redact(), { timeline })).rejects.toThrow("Run the cut pass first.");
  }, 5000);
});

describe("redact with a judge", () => {
  it("asks the judge once per screen and blurs what it says is personal, over even odds", async () => {
    expect.assertions(2);
    const shown: unknown[] = [],
      judge = judgeSaying({ Name: 0.9, Phone: 0.5 }, shown);
    await expect(overlaysOf(redact({ judge: true }), cutBuild, { judge })).resolves.toStrictEqual([
      { at: 800, duration: 6725, kind: "redact", rect: NAME },
    ]);
    expect(shown).toStrictEqual(["list", "form", "named", "filled"].map((id) => ({ screen: timeline.screens[id]?.text, where: timeline.screens[id]?.where })));
  }, 5000);

  it("doesn't ask the judge unless told to", async () => {
    expect.assertions(2);
    const shown: unknown[] = [];
    await expect(overlaysOf(redact(), cutBuild, { judge: judgeSaying({ Name: 0.9 }, shown) })).resolves.toStrictEqual([]);
    expect(shown).toStrictEqual([]);
  }, 5000);

  it("says so when told to ask a judge it doesn't have, and blurs by the patterns alone", async () => {
    expect.assertions(2);
    const logged = await onBench(async (bench) => {
      await expect(redact({ judge: true, match: [/phone/iu] }).run(cutBuild, bench.context)).resolves.toHaveProperty(
        "composition.overlays",
        [{ at: 800, duration: 6725, kind: "redact", rect: PHONE }],
      );
      return bench.logged;
    });
    expect(logged).toStrictEqual(["redact: no judge in the context, so only the patterns decide what is blurred."]);
  }, 5000);

  it("is keyed by its options, each pattern as its source and flags", () => {
    expect.assertions(2);
    expect(redact({ judge: true, match: [/phone/iu, /\d{3}/gu] }).settings).toStrictEqual({ judge: true, match: [["phone", "iu"], [String.raw`\d{3}`, "gu"]] });
    expect(redact().settings).toStrictEqual({ judge: false, match: [] });
  }, 1000);

  it("is keyed by the judge only when it asks one", () => {
    expect.assertions(2);
    expect(redact({ judge: true }).uses).toStrictEqual(["judge"]);
    expect(redact().uses).toStrictEqual([]);
  }, 1000);
});
