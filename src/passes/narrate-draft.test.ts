import type { Line, Script } from "#formats/script";
import { describe, expect, it } from "vitest";
import { narrationContext, scriptedWriter, storyTimeline } from "#passes/narrate.fixture";
import { narrate } from "#passes/narrate";

/** What one narration run made: the lines, what it logged and what the writer was asked. */
interface Drafted {
  lines: Line[];
  logged: string[];
  writer: ReturnType<typeof scriptedWriter>;
}

/**
 * A writer's answer, as the JSON it would send.
 * @param {[string, string][]} lines - Anchor and words for each line.
 * @returns {string} The answer.
 */
const answer = (lines: [string, string][]): string => JSON.stringify(lines.map(([anchor, text]) => ({ anchor, text }))),
  /**
   * Narrates the story timeline with a writer that gives these answers in turn.
   * @param {string[]} answers - The writer's answers.
   * @param {Script} script - A saved script, when the test has one.
   * @returns {Promise<Drafted>} What the run made.
   */
  draftWith = async (answers: string[], script?: Script): Promise<Drafted> => {
    const writer = scriptedWriter(answers),
      logged: string[] = [],
      built = await narrate().run({ timeline: storyTimeline(), ...(script && { script }) }, narrationContext(logged, writer));
    return { lines: built.script?.lines ?? [], logged, writer };
  },
  /**
   * The words on one action's line.
   * @param {Line[]} lines - The script's lines.
   * @param {string} action - The action's id.
   * @returns {string | null} The words, or null when it has no line.
   */
  textOn = (lines: readonly Line[], action: string): string | null =>
    lines.find((line) => typeof line.anchor === "object" && line.anchor.action === action)?.text ?? null;

describe("narrate's anchors for drafted lines", () => {
  it("moves a line on a failed step to the free step nearest in time", async () => {
    expect.assertions(2);
    // The failed a3 started at 4600ms: a4 (6800ms) is nearer than a1 (1500ms).
    const { lines } = await draftWith([answer([["open", "Adding Omar."], ["a3", "Add his number."], ["close", "Done."]])]);
    expect(textOn(lines, "a4")).toBe("Add his number.");
    expect(textOn(lines, "a3")).toBeNull();
  }, 1000);

  it("moves a line on a step that has one to the next free step, never an earlier one", async () => {
    expect.assertions(2);
    // The authored a2 started at 3100ms: a1 (1500ms) is nearer, but saying it there would come before the name is typed.
    const { lines } = await draftWith([answer([["open", "Adding Omar."], ["a2", "Type his name."], ["close", "Done."]])]);
    expect(textOn(lines, "a4")).toBe("Type his name.");
    expect(textOn(lines, "a1")).toBeNull();
  }, 1000);

  it("puts a line on a step the timeline doesn't have after the line before it", async () => {
    expect.assertions(1);
    const { lines } = await draftWith([answer([["open", "Adding Omar."], ["a1", "Start here."], ["a9", "Then save."], ["close", "Done."]])]);
    expect(textOn(lines, "a4")).toBe("Then save.");
  }, 1000);

  it("joins lines that land on one step", async () => {
    expect.assertions(1);
    const { lines } = await draftWith([answer([["open", "Adding Omar."], ["a1", "Start here."], ["a1", "Open the form."], ["close", "Done."]])]);
    expect(textOn(lines, "a1")).toBe("Start here. Open the form.");
  }, 1000);

  it("takes out dashes and exclamation marks a writer slipped in", async () => {
    expect.assertions(1);
    const { lines } = await draftWith([answer([["open", "Adding Omar — fast!"], ["close", "Done!!"]])]);
    expect(lines.map((line) => line.text)).toStrictEqual(["Adding Omar, fast.", "Name and phone number are all you need.", "Done."]);
  }, 1000);
});

describe("narrate's drafted lines on anchors already taken", () => {
  it("leaves out a line on a taken step when no free step comes after it, and says so", async () => {
    expect.assertions(3);
    const saved: Script = { language: "en", lines: [{ anchor: { action: "a4" }, locked: true, text: "Save." }], timeline: "add-customer", version: 1 },
      { lines, logged } = await draftWith([answer([["open", "Adding Omar."], ["a4", "Save, and he's in."], ["close", "Done."]])], saved);
    expect(textOn(lines, "a1")).toBeNull();
    expect(textOn(lines, "a4")).toBe("Save.");
    expect(logged).toContain('narrate: left out "Save, and he\'s in.": no step from a4 on is free for it');
  }, 1000);

  it("leaves out an opening line when one is already written, and says so", async () => {
    expect.assertions(2);
    const saved: Script = { language: "en", lines: [{ anchor: "open", locked: true, text: "Meet Omar." }], timeline: "add-customer", version: 1 },
      { lines, logged } = await draftWith([answer([["open", "Adding Omar."], ["a1", "Start here."], ["close", "Done."]])], saved);
    expect(lines.filter((line) => line.anchor === "open")).toStrictEqual([{ anchor: "open", locked: true, text: "Meet Omar." }]);
    expect(logged).toContain('narrate: left out "Adding Omar.": open already has a line');
  }, 1000);
});

describe("narrate's reading of the writer's answer", () => {
  it("reads JSON wrapped in prose or a code fence", async () => {
    expect.assertions(2);
    const { lines, writer } = await draftWith([`Here it is:\n\`\`\`json\n${answer([["open", "Adding Omar."], ["close", "Done."]])}\n\`\`\``]);
    expect(writer.requests).toHaveLength(1);
    expect(lines.map((line) => line.text)).toStrictEqual(["Adding Omar.", "Name and phone number are all you need.", "Done."]);
  }, 1000);

  it("asks once more, naming the problem, when an answer isn't JSON", async () => {
    expect.assertions(2);
    const { lines, writer } = await draftWith(["Sure, here's a voiceover.", answer([["open", "Adding Omar."], ["close", "Done."]])]);
    expect(writer.requests[1]?.prompt).toContain("Your last answer couldn't be used: it wasn't a JSON array. Answer again with only the JSON array.");
    expect(lines).toHaveLength(3);
  }, 1000);

  it("asks once more when the answer has no closing line", async () => {
    expect.assertions(1);
    const { writer } = await draftWith([answer([["open", "Adding Omar."]]), answer([["open", "Adding Omar."], ["close", "Done."]])]);
    expect(writer.requests[1]?.prompt).toContain("Your last answer couldn't be used: it had no line anchored on close.");
  }, 1000);

  it("asks once more when a line has no words", async () => {
    expect.assertions(1);
    const { writer } = await draftWith(['[{"anchor": "open"}]', answer([["open", "Adding Omar."], ["close", "Done."]])]);
    expect(writer.requests[1]?.prompt).toContain('Your last answer couldn\'t be used: every item needs an "anchor" and some "text".');
  }, 1000);

  it("fails, naming the writer and the problem, when the second answer can't be used either", async () => {
    expect.assertions(1);
    await expect(draftWith(["No.", "Still no."])).rejects.toThrow("The narration scripted-writer wrote couldn't be used: it wasn't a JSON array.");
  }, 1000);
});
