import { checkComposition, checkScript, checkTimeline } from "#formats/validate";
import { composition, script, timeline } from "#formats/examples/add-customer";
import { describe, expect, it } from "vitest";
import type { Composition } from "#formats/composition";

/** The double-speed clip in the example, at normal speed. */
const slowed = { at: 3200, from: 4350, rate: 1, to: 6100 };

describe("the add-customer example", () => {
  it("is a sound timeline, script and composition", () => {
    expect.assertions(3);
    expect(checkTimeline(timeline)).toStrictEqual([]);
    expect(checkScript(script, timeline)).toStrictEqual([]);
    expect(checkComposition(composition)).toStrictEqual([]);
  }, 1000);
});

describe(checkTimeline, () => {
  it("names an action whose screen is missing", () => {
    expect.assertions(1);
    const { form: _gone, ...screens } = timeline.screens;
    expect(checkTimeline({ ...timeline, screens })).toStrictEqual([`Action "a2" saw screen "form", which isn't in screens.`]);
  }, 1000);

  it("names events out of order", () => {
    expect.assertions(1);
    expect(checkTimeline({ ...timeline, events: timeline.events.toReversed() })).toContain(
      "Event at 4600ms comes before the one at 6800ms.",
    );
  }, 1000);

  it("names an empty value, which a replay couldn't find in what was typed", () => {
    expect.assertions(1);
    expect(checkTimeline({ ...timeline, values: { name: "Omar", phone: "" } })).toStrictEqual(['Value "phone" is empty, so a replay can\'t find where it was typed.']);
  }, 1000);
});

describe(checkScript, () => {
  it("names a line anchored on an action that isn't there", () => {
    expect.assertions(1);
    const broken = { ...script, lines: [{ anchor: { action: "a9" }, text: "Gone." }] };
    expect(checkScript(broken, timeline)).toStrictEqual([`The line "Gone." starts on action "a9", which isn't in the timeline.`]);
  }, 1000);

  it("names a line written for another action than the one now at its anchor", () => {
    expect.assertions(1);
    const moved = { ...script, lines: [{ anchor: { action: "a4" }, for: 'click button "Delete"', text: "Delete him." }] };
    expect(checkScript(moved, timeline)).toStrictEqual([`The line "Delete him." was written for click button "Delete", but action "a4" is click button "Save".`]);
  }, 1000);
});

describe(checkComposition, () => {
  it("names a gap between clips", () => {
    expect.assertions(1);
    const [problem] = checkComposition({ ...composition, video: composition.video.toSpliced(1, 1) });
    expect(problem).toBe("A clip starts at 1850ms; the one before it ends at 800ms.");
  }, 1000);

  it("counts a faster clip by its played length", () => {
    expect.assertions(1);
    // The double-speed clip covers 1750ms of footage in 875ms. At normal speed the next clip no longer lines up.
    const [problem] = checkComposition({ ...composition, video: composition.video.with(3, slowed) });
    expect(problem).toBe("A clip starts at 4075ms; the one before it ends at 4950ms.");
  }, 1000);

  it("names a caption with an undefined style", () => {
    expect.assertions(1);
    const captions = [{ at: 0, duration: 800, style: "title", text: "Hi." }];
    expect(checkComposition({ ...composition, captions })).toStrictEqual([`The caption "Hi." uses style "title", which isn't defined.`]);
  }, 1000);

  it("names an overlay no renderer draws, and text with an undefined style", () => {
    expect.assertions(1);
    // Saved compositions are JSON: a plugin or a hand edit can write a kind the types don't know.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The point of the test: JSON the types would refuse, read as the file would be.
    const overlays = JSON.parse('[{"at":100,"duration":500,"kind":"arrow","rect":{"height":10,"left":0,"top":0,"width":10}},{"at":0,"duration":800,"kind":"text","rect":{"height":60,"left":0,"top":0,"width":800},"style":"badge","text":"New"}]') as Composition["overlays"];
    expect(checkComposition({ ...composition, overlays })).toStrictEqual([
      'An overlay at 100ms is a "arrow", which no renderer draws: draw it as an image or text overlay.',
      `The text "New" uses style "badge", which isn't defined.`,
    ]);
  }, 1000);
});
