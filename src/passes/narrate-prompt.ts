/**
 * What the narrate pass asks the writer: the rules (spoken, plain, about the viewer, only
 * what happened), the audience, and the run's steps as the writer reads them. Product-agnostic:
 * the product's name comes from the brand, never from here.
 */
import type { ActionEvent, Timeline } from "#formats/timeline";
import type { Anchor } from "#formats/script";
import type { PassContext } from "#contracts/plugins";
import type { Story } from "#passes/narrate";
import type { WriteRequest } from "#contracts/models";
import { describeAction } from "#core/actions";
import { shownActions } from "#formats/events";

const MS_PER_SECOND = 1000,
  ONE_DECIMAL = 1,
  ENDS = ["open", "close"],
  AUDIENCES: Record<PassContext["audience"], string> = {
    external: 'The viewer is a customer learning to do this themselves. Speak to them as "you", about their own work and what it gets them.',
    internal:
      "The viewer is a teammate who knows the product and wants to see what this flow does. Be brief and concrete, and name the screens and controls they will recognise.",
  },
  SYSTEM = [
    "You write the voiceover for a short screen recording of someone using a product.",
    "Write one continuous voiceover, cut into lines. Each line is anchored on the step it talks about and is said while that step is on screen.",
    "",
    "Rules:",
    "- Spoken words: short sentences that sound natural read aloud, in plain everyday words.",
    '- Talk about the task the viewer is doing and what it gets them. Leave the tool, the recording and whoever drove it out of it (no "the system", "the agent", "now we click", "the screen shows").',
    "- Only what the steps show happened. No feature, number or result the steps don't show.",
    "- Calm and plain: no dashes as pauses, no exclamation marks, no buzzwords, no sales talk.",
    "- Short lines, twelve words at most: each is said while its step plays. Skip steps that need no words.",
    '- Begin with one line anchored "open" saying what the viewer is about to see done, and end with one anchored "close" saying what was done.',
    "- Lines already written stay exactly as they are. Write around them so the whole reads as one voice, don't repeat them, and anchor nothing on a step that already has one.",
    "",
    "Answer with only a JSON array and no other text, in the order the lines are said:",
    '[{"anchor": "open", "text": "..."}, {"anchor": "<step id>", "text": "..."}, {"anchor": "close", "text": "..."}]',
  ].join("\n"),
  /**
   * An anchor's name: "open", "close", or the action's id.
   * @param {Anchor} anchor - The anchor.
   * @returns {string} Its name.
   */
  anchorName = (anchor: Anchor): string => {
    if (typeof anchor === "string") {
      return anchor;
    }
    return anchor.action;
  },
  /**
   * One step as the writer reads it: its id, what happened, where, why, and for how long.
   * @param {ActionEvent} event - The action.
   * @param {Timeline} timeline - Its timeline, for the screen it happened on.
   * @param {Map<string, string>} written - Lines already written, by anchor name.
   * @returns {string} The step's line in the prompt.
   */
  describeStep = (event: ActionEvent, timeline: Timeline, written: Map<string, string>): string => {
    const where = timeline.screens[event.before]?.where ?? "",
      seconds = ((event.end - event.start) / MS_PER_SECOND).toFixed(ONE_DECIMAL),
      line = written.get(event.id),
      step = `- ${event.id}: ${describeAction(event.action)} on ${where}, to ${event.why} (${seconds}s).`;
    if (typeof line === "string") {
      return `${step} Already written: "${line}"`;
    }
    return step;
  },
  /**
   * How the run ended, so the narration never claims an outcome it didn't reach.
   * @param {Timeline} timeline - The timeline.
   * @returns {string} The words.
   */
  describeEnding = (timeline: Timeline): string => {
    if (timeline.result.reached) {
      return `It ended with: ${timeline.outcome}`;
    }
    return `It did not get as far as: ${timeline.outcome}. Narrate only the steps below.`;
  },
  /**
   * The request for the writer: the rules, the audience, and the run's steps.
   * @param {Story} story - What happened and what is already written.
   * @returns {WriteRequest} The request.
   */
  draftRequest = (story: Story): WriteRequest => {
    const written = new Map(story.kept.map((line) => [anchorName(line.anchor), line.text])),
      steps = shownActions(story.timeline).map((event) => describeStep(event, story.timeline, written)),
      ends = ENDS.filter((name) => written.has(name)).map((name) => `Already written for ${name}: "${written.get(name) ?? ""}"`);
    return {
      prompt: [
        `Product: ${story.product}`,
        `What the person set out to do: ${story.timeline.goal}`,
        describeEnding(story.timeline),
        `Write in this language: ${story.language}`,
        "",
        "Steps, in order:",
        ...steps,
        ...ends,
        "",
        `Anchors that still need a line: ${[...story.free].join(", ")}`,
      ].join("\n"),
      system: `${SYSTEM}\n\n${AUDIENCES[story.audience]}`,
    };
  };

export { ENDS, anchorName, draftRequest };
