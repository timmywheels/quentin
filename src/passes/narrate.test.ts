import { AUTHORED, narrationContext, scriptedWriter, storyTimeline } from "#passes/narrate.fixture";
import type { Line, Script, Spoken } from "#formats/script";
import { describe, expect, it } from "vitest";
import { narrate } from "#passes/narrate";

/* What each action of the story timeline does, as a line's `for` names it. */
const ADD = 'click button "Add customer"',
  /* A sha256 written out in hex. */
  CHARS_IN_SHA256 = 64,
  CLIP = { asset: { path: "voice/1.mp3", sha256: "1".repeat(CHARS_IN_SHA256) }, ms: 900, voice: "say:samantha" },
  DRAFT = JSON.stringify([
    { anchor: "open", text: "Here's how to add a customer." },
    { anchor: "a1", text: "Start from your customer list." },
    { anchor: "a4", text: "Save, and he's in your list." },
    { anchor: "close", text: "That's all it takes." },
  ]),
  /* Open, close, and a line on each of the story's three shown actions. */
  LINES_IN_SCRIPT = 5,
  NAME = 'type textbox "Name"',
  SAVE = 'click button "Save"',
  /* Where the line on Save sits in the script: after open, a1 and a2. */
  SAVE_LINE = 3,
  /**
   * A saved script for the story timeline.
   * @param {Line[]} lines - Its lines.
   * @returns {Script} The script.
   */
  saved = (lines: Line[]): Script => ({ language: "en", lines, timeline: "add-customer", version: 1 }),
  /**
   * A recording of these words.
   * @param {string} text - What it says.
   * @returns {Spoken} The recording.
   */
  spoken = (text: string): Spoken => ({ ...CLIP, text }),
  /**
   * A script's lines without the one on an action, as when a writer skips a step that needs no words.
   * @param {Script | undefined} script - The script.
   * @param {string} action - The action left without a line.
   * @returns {Line[]} The other lines.
   */
  without = (script: Script | undefined, action: string): Line[] =>
    (script?.lines ?? []).filter((line) => typeof line.anchor !== "object" || line.anchor.action !== action);

describe("narrate without a writer", () => {
  it("keeps the scenario's lines and the saved script's, word for word", { timeout: 1000 }, async () => {
    expect.assertions(2);
    const logged: string[] = [],
      built = await narrate().run(
        {
          script: saved([
            { anchor: { action: "a1" }, text: "An old draft." },
            { anchor: { action: "a4" }, audio: spoken("Save it."), locked: true, text: "Save it." },
            { anchor: { action: "a9" }, locked: true, text: "A step that's gone." },
          ]),
          timeline: storyTimeline(),
        },
        narrationContext(logged),
      );
    expect(built.script).toStrictEqual(
      saved([
        { anchor: { action: "a1" }, for: ADD, text: "An old draft." },
        { anchor: { action: "a2" }, for: NAME, locked: true, text: AUTHORED },
        { anchor: { action: "a4" }, audio: spoken("Save it."), for: SAVE, locked: true, text: "Save it." },
      ]),
    );
    expect(logged).toStrictEqual([
      'narrate: left out the locked line "A step that\'s gone.": its action a9 is no longer in the timeline',
      "narrate: no writer, so only the lines already written",
      "narrate: 3 lines, 0 drafted",
    ]);
  });

  it("writes in the language asked for, else the saved script's", { timeout: 1000 }, async () => {
    expect.assertions(2);
    const timeline = storyTimeline(),
      asked = await narrate({ language: "fr" }).run({ timeline }, narrationContext([])),
      kept = await narrate().run({ script: { ...saved([]), language: "de" }, timeline }, narrationContext([]));
    expect(asked.script?.language).toBe("fr");
    expect(kept.script?.language).toBe("de");
  });
});

describe("narrate with a writer", () => {
  it("drafts the lines nobody wrote and puts them in the order they are said", { timeout: 1000 }, async () => {
    expect.assertions(1);
    const writer = scriptedWriter([DRAFT]),
      built = await narrate().run({ timeline: storyTimeline() }, narrationContext([], writer));
    expect(built.script?.lines).toStrictEqual([
      { anchor: "open", text: "Here's how to add a customer." },
      { anchor: { action: "a1" }, for: ADD, text: "Start from your customer list." },
      { anchor: { action: "a2" }, for: NAME, locked: true, text: AUTHORED },
      { anchor: { action: "a4" }, for: SAVE, text: "Save, and he's in your list." },
      { anchor: "close", text: "That's all it takes." },
    ]);
  });

  it("tells the writer what happened, what is written and what still needs a line", { timeout: 1000 }, async () => {
    expect.hasAssertions();
    const writer = scriptedWriter([DRAFT]),
      prompt = await narrate()
        .run({ timeline: storyTimeline() }, narrationContext([], writer))
        .then(() => writer.requests[0]?.prompt);
    expect(prompt).toContain("Product: Acme Labs\nWhat the person set out to do: Add a new customer named Omar with his phone number, and save.");
    expect(prompt).toContain('- a1: click button "Add customer" on /customers, to open the form for a new customer (0.8s).');
    expect(prompt).toContain(`- a2: type "Omar" into textbox "Name" on /customers/new, to enter his name (1.1s). Already written: "${AUTHORED}"`);
    // The failed step didn't happen as far as the viewer can tell, so the writer never hears of it.
    expect(prompt).not.toContain("a3");
    expect(prompt).toContain("Anchors that still need a line: open, a1, a4, close");
  });

  it("sets the writer's rules and shapes them for the audience", { timeout: 1000 }, async () => {
    expect.hasAssertions();
    const external = scriptedWriter([DRAFT]),
      internal = scriptedWriter([DRAFT]),
      timeline = storyTimeline();
    await narrate().run({ timeline }, narrationContext([], external));
    await narrate().run({ timeline }, { ...narrationContext([], internal), audience: "internal" });
    expect(external.requests[0]?.system).toContain("- Calm and plain: no dashes as pauses, no exclamation marks, no buzzwords, no sales talk.");
    expect(external.requests[0]?.system).toContain("Leave the tool, the recording and whoever drove it out of it");
    expect(external.requests[0]?.system).toContain('Speak to them as "you"');
    expect(internal.requests[0]?.system).toContain("The viewer is a teammate who knows the product");
  });

});

describe("narrate around what is already said", () => {
  it("doesn't ask the writer when every anchor already has a line", { timeout: 1000 }, async () => {
    expect.assertions(2);
    const writer = scriptedWriter([DRAFT]),
      lines: Line[] = [
        { anchor: "open", locked: true, text: "Adding a customer." },
        { anchor: { action: "a1" }, locked: true, text: "Open the form." },
        { anchor: { action: "a4" }, locked: true, text: "Save." },
        { anchor: "close", locked: true, text: "Done." },
      ],
      built = await narrate().run({ script: saved(lines), timeline: storyTimeline() }, narrationContext([], writer));
    expect(writer.requests).toStrictEqual([]);
    expect(built.script?.lines).toHaveLength(LINES_IN_SCRIPT);
  });

  it("leaves out a recording whose words a person has since edited", { timeout: 1000 }, async () => {
    expect.assertions(1);
    const built = await narrate().run(
      {
        script: saved([{ anchor: { action: "a4" }, audio: spoken("Hit save."), locked: true, text: "Save it." }]),
        timeline: storyTimeline(),
      },
      narrationContext([]),
    );
    expect(built.script?.lines[1]).toStrictEqual({ anchor: { action: "a4" }, for: SAVE, locked: true, text: "Save it." });
  });

  it("is keyed by the language it was asked for", { timeout: 1000 }, () => {
    expect.assertions(2);
    expect(narrate({ language: "fr" }).settings).toStrictEqual({ language: "fr" });
    expect(narrate().settings).toStrictEqual({ language: null });
  });
});

describe("narrate on a rebuild", () => {
  it("doesn't ask the writer again once the script has its opening and closing lines", { timeout: 1000 }, async () => {
    expect.assertions(2);
    const writer = scriptedWriter([DRAFT, DRAFT]),
      first = await narrate().run({ timeline: storyTimeline() }, narrationContext([], writer)),
      skipped = without(first.script, "a1"),
      again = await narrate().run({ script: saved(skipped), timeline: storyTimeline() }, narrationContext([], writer));
    expect(writer.requests).toHaveLength(1);
    expect(again.script?.lines).toStrictEqual(skipped);
  });

  it("gives the scenario's line its action, over a saved line there", { timeout: 1000 }, async () => {
    expect.hasAssertions();
    const logged: string[] = [],
      built = await narrate().run(
        { script: saved([{ anchor: { action: "a2" }, locked: true, text: "Type his name." }]), timeline: storyTimeline() },
        narrationContext(logged),
      );
    expect(built.script?.lines).toStrictEqual([{ anchor: { action: "a2" }, for: NAME, locked: true, text: AUTHORED }]);
    expect(logged[0]).toBe(`narrate: the scenario's line "${AUTHORED}" replaces the locked line "Type his name." on a2`);
    await narrate().run({ script: saved([{ anchor: { action: "a2" }, text: "Type his name." }]), timeline: storyTimeline() }, narrationContext(logged));
    expect(logged).toContain(`narrate: the scenario's line "${AUTHORED}" replaces the saved line "Type his name." on a2`);
  });

  it("keeps saved lines and their recordings, drafting only the anchors with no line", { timeout: 1000 }, async () => {
    expect.hasAssertions();
    const writer = scriptedWriter([DRAFT]),
      lines: Line[] = [
        { anchor: { action: "a1" }, audio: spoken("Start from your customer list."), text: "Start from your customer list." },
        { anchor: { action: "a4" }, audio: spoken("Hit save."), text: "Hit save." },
      ],
      built = await narrate().run({ script: saved(lines), timeline: storyTimeline() }, narrationContext([], writer));
    expect(built.script?.lines[1]).toStrictEqual({
      anchor: { action: "a1" },
      audio: spoken("Start from your customer list."),
      for: ADD,
      text: "Start from your customer list.",
    });
    expect(built.script?.lines[SAVE_LINE]).toStrictEqual({ anchor: { action: "a4" }, audio: spoken("Hit save."), for: SAVE, text: "Hit save." });
    expect(built.script?.lines.map((line) => line.text)).toStrictEqual([
      "Here's how to add a customer.",
      "Start from your customer list.",
      AUTHORED,
      "Hit save.",
      "That's all it takes.",
    ]);
  });
});

describe("narrate after recording again", () => {
  it("says a scenario line once when the scenario moves it to another step", { timeout: 1000 }, async () => {
    expect.assertions(2);
    const logged: string[] = [],
      built = await narrate().run(
        // The last build saved the scenario's line on a1; the scenario now says it on a2.
        { script: saved([{ anchor: { action: "a1" }, for: ADD, locked: true, text: AUTHORED }]), timeline: storyTimeline() },
        narrationContext(logged),
      );
    expect(built.script?.lines.map((line) => line.text)).toStrictEqual([AUTHORED]);
    expect(logged[0]).toBe(`narrate: left out the locked line "${AUTHORED}" on a1: the scenario says it on another step now`);
  });

  it("drops a saved line whose action now does something other than what it was written for", { timeout: 1000 }, async () => {
    expect.assertions(2);
    const logged: string[] = [],
      built = await narrate().run(
        {
          script: saved([
            { anchor: { action: "a1" }, for: ADD, text: "Open the form." },
            // A new recording put another step on a4: this line was about deleting.
            { anchor: { action: "a4" }, for: 'click button "Delete"', locked: true, text: "Delete him." },
          ]),
          timeline: storyTimeline(),
        },
        narrationContext(logged),
      );
    expect(built.script?.lines.map((line) => line.text)).toStrictEqual(["Open the form.", AUTHORED]);
    expect(logged[0]).toBe('narrate: left out the locked line "Delete him.": it was written for click button "Delete", but a4 is now click button "Save"');
  });
});
