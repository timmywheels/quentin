import { composition, script, timeline } from "#formats/examples/add-customer";
import { cutFilm, onBench, overlaysOf } from "#passes/look-fixture";
import { describe, expect, it } from "vitest";
import type { Composition } from "#formats/composition";
import type { Script } from "#formats/script";
import type { Timeline } from "#formats/timeline";
import { build } from "#core/build";
import { cursor } from "#passes/cursor";
import { cut } from "#passes/cut";
import { highlight } from "#passes/highlight";

/**
 * The example timeline with one action failed.
 * @param {string} id - The action that failed.
 * @returns {Timeline} The timeline.
 */
const failing = (id: string): Timeline => ({
    ...timeline,
    events: timeline.events.map((event) => {
      if (event.kind !== "action" || event.id !== id) {
        return event;
      }
      return { ...event, error: "Not clickable", ok: false };
    }),
  }),
  /**
   * The example timeline with one click made a point: the cursor goes there and presses nothing.
   * @param {string} id - The click that becomes a point.
   * @returns {Timeline} The timeline.
   */
  pointing = (id: string): Timeline => ({
    ...timeline,
    events: timeline.events.map((event) => {
      if (event.kind !== "action" || event.id !== id || event.action.kind !== "click") {
        return event;
      }
      return { ...event, action: { kind: "point", target: event.action.target } };
    }),
  }),
  /**
   * The example timeline with the phone typed into made a point at Save, just before Save is clicked.
   * @returns {Timeline} The timeline.
   */
  pointingAtSave = (): Timeline => {
    const save = timeline.events.find((event) => event.kind === "action" && event.id === "a4");
    return {
      ...timeline,
      events: timeline.events.map((event) => {
        if (event.kind !== "action" || event.id !== "a3" || save?.kind !== "action") {
          return event;
        }
        return { ...event, action: { kind: "point", target: { name: "Save", role: "button" } }, ...(save.rect && { rect: save.rect }) };
      }),
    };
  },
  /**
   * The example script with Save's line changed to "Save it.", to be placed early.
   * @returns {Script} The script.
   */
  saveSaidEarly = (): Script => ({
    ...script,
    lines: script.lines.map((line) => {
      if (typeof line.anchor !== "object" || line.anchor.action !== "a4") {
        return line;
      }
      return Object.assign(structuredClone(line), { text: "Save it." });
    }),
  }),
  /**
   * The example timeline with the phone number typed until 100ms before Save is clicked.
   * @returns {Timeline} The timeline.
   */
  rushed = (): Timeline => ({
    ...timeline,
    events: timeline.events.map((event) => {
      if (event.kind !== "action" || event.id !== "a3") {
        return event;
      }
      return Object.assign(structuredClone(event), { end: 6700 });
    }),
  }),
  /* A long opening line runs into a1's moment, so the cut holds the picture before a1 while a1's line is said. */
  HELD: Script = {
    language: "en",
    lines: [
      { anchor: "open", audio: { asset: { path: "voice/0.mp3", sha256: "0".repeat(64) }, ms: 1500, text: "Here's how.", voice: "say:samantha" }, text: "Here's how." },
      { anchor: { action: "a1" }, text: "Open the form." },
    ],
    timeline: "add-customer",
    version: 1,
  },
  /**
   * The example cut with the held script, then marked by the cursor and highlight passes.
   * @returns {Promise<Composition | undefined>} The composition.
   */
  heldFilm = async (): Promise<Composition | undefined> => {
    const made = await onBench(async ({ context }) => {
      const built = await build({
        context,
        passes: [cut({ canvas: composition.canvas, styles: composition.styles }), cursor(), highlight()],
        script: HELD,
        timeline,
      });
      return built.composition;
    });
    return made;
  };

describe("highlight and cursor on a held action", () => {
  it("press a1 as the footage plays on after the hold, near the end of its line, and outline it from the line's start until just after the press", { timeout: 5000 }, async () => {
    expect.hasAssertions();
    const made = await heldFilm(),
      line = made?.captions.find((caption) => caption.text === "Open the form."),
      held = made?.video.find((clip) => "hold" in clip);
    // "Open the form." reads for 2200ms from 1750, so a1 plays 300ms before it ends.
    expect(held).toStrictEqual({ at: 680, duration: 2850, hold: 1380 });
    expect(line?.at).toBe(1750);
    // On from the line's start (before the cursor sets off at 2850), off 150ms after the press.
    expect(made?.overlays.find((overlay) => overlay.kind === "highlight")).toMatchObject({ at: 1750, duration: 2050 });
    expect(made?.cursor.find((key) => key.down === true)?.at).toBe(3650);
    // The cursor glides to the button during the line, landing before the press.
    expect(made?.cursor.slice(1, 3).map(({ at, left }) => ({ at, left }))).toStrictEqual([
      { at: 2850, left: 960 },
      { at: 3450, left: 1680 },
    ]);
  });
});

describe(highlight, () => {
  it("outlines each clicked control once, from when the cursor sets off for it until 150ms after its click, and not the fields typed into", { timeout: 5000 }, async () => {
    expect.assertions(1);
    // Save's line starts after the cursor sets off, 800ms before the click at 5225.
    await expect(overlaysOf(highlight())).resolves.toStrictEqual([
      { at: 0, duration: 950, kind: "highlight", rect: { height: 48, left: 1584, top: 115, width: 192 } },
      { at: 4425, duration: 950, kind: "highlight", rect: { height: 53, left: 1104, top: 744, width: 144 } },
    ]);
  });

  it("starts when the action's line starts, if that is first, but never before its screen is on film", { timeout: 5000 }, async () => {
    expect.assertions(1);
    const said = { ...cutFilm, captions: [...cutFilm.captions, { at: 3000, duration: 1000, style: "caption", text: "Save it." }] },
      highlights = await overlaysOf(highlight(), { composition: said, script: saveSaidEarly(), timeline });
    // Save's line starts at 3000, but the phone number is typed until 4075 on the film: Save's form is on film from then.
    expect(highlights.map((overlay) => [overlay.at, overlay.at + overlay.duration])).toStrictEqual([
      [0, 950],
      [4075, 5375],
    ]);
  });

  it("leaves out a click that failed", { timeout: 5000 }, async () => {
    expect.assertions(1);
    const highlights = await overlaysOf(highlight(), { composition: cutFilm, timeline: failing("a1") });
    expect(highlights.map((overlay) => overlay.at)).toStrictEqual([4425]);
  });

  it("outlines a control pointed at while the cursor rests on it", { timeout: 5000 }, async () => {
    expect.assertions(1);
    const highlights = await overlaysOf(highlight(), { composition: cutFilm, timeline: pointing("a1") });
    // The point at Add customer stays while the cursor rests, until 1850, then fades.
    expect(highlights.map((overlay) => [overlay.at, overlay.at + overlay.duration])).toStrictEqual([
      [0, 2000],
      [4425, 5375],
    ]);
  });

});

describe("highlight's timing", () => {
  it("keeps one outline when the next action is on the same control, rather than blinking it off and on", { timeout: 5000 }, async () => {
    expect.assertions(1);
    const highlights = await overlaysOf(highlight(), { composition: cutFilm, timeline: pointingAtSave() });
    expect(highlights.map((overlay) => [overlay.at, overlay.at + overlay.duration, overlay.rect.top])).toStrictEqual([
      [0, 950, 115],
      [3200, 5375, 744],
    ]);
  });

  it("leaves out an outline too short to read", { timeout: 5000 }, async () => {
    expect.assertions(1);
    // The phone number is typed until 100ms before Save is clicked: no time to show Save's outline.
    const highlights = await overlaysOf(highlight(), { composition: cutFilm, timeline: rushed() });
    expect(highlights.map((overlay) => overlay.rect.top)).toStrictEqual([115]);
  });

  it("keeps the overlays the composition already had", { timeout: 5000 }, async () => {
    expect.assertions(1);
    const earlier = { at: 0, duration: 100, kind: "highlight", rect: { height: 1, left: 0, top: 0, width: 1 } } as const,
      highlights = await overlaysOf(highlight(), { composition: { ...cutFilm, overlays: [earlier] }, timeline });
    expect(highlights[0]).toStrictEqual(earlier);
  });

  it("asks for the cut first", { timeout: 5000 }, async () => {
    expect.assertions(1);
    await expect(overlaysOf(highlight(), { timeline })).rejects.toThrow("Run the cut pass first.");
  });

  it("takes no options", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(highlight().settings).toStrictEqual({});
  });
});
