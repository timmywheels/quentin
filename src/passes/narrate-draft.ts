/**
 * The narrate pass's talk with the writer: asking for the draft, reading the answer back
 * (once more when it can't be used), and placing each drafted line on an anchor still free.
 */
import type { Anchor, Line } from "#formats/script";
import { ENDS, draftRequest } from "#passes/narrate-prompt";
import { actionsOf, shownActions } from "#formats/events";
import type { Story } from "#passes/narrate";
import type { Writer } from "#contracts/models";

/** One line as the writer answers it: the anchor by name ("open", "close" or an action id). */
interface Draft {
  anchor: string;
  text: string;
}

const LAST = -1,
  NEXT = 1,
  NONE = 0,
  FILM_START = 0,
  /** Spoken lines don't need them: a dash reads as a pause, and "!" as a shout. */
  DASH = /\s*[\u2013\u2014]\s*/gu,
  EXCLAMATION = /!+/gu,
  SPACES = /\s+/gu,
  /**
   * An anchor from its name.
   * @param {string} name - "open", "close", or an action id.
   * @returns {Anchor} The anchor.
   */
  anchorFrom = (name: string): Anchor => {
    if (name === "open" || name === "close") {
      return name;
    }
    return { action: name };
  },
  /**
   * The JSON in a writer's answer, which may come wrapped in prose or a code fence.
   * @param {string} answer - The writer's answer.
   * @returns {unknown} The array from the first "[" to the last "]" parsed, or null when there is none.
   */
  parseAnswer = (answer: string): unknown => {
    try {
      const value: unknown = JSON.parse(answer.slice(answer.indexOf("["), answer.lastIndexOf("]") + NEXT));
      return value;
    } catch {
      return null;
    }
  },
  /**
   * Whether one item of the answer is a line with an anchor and some words.
   * @param {unknown} item - One item of the array.
   * @returns {boolean} True when it is.
   */
  isDraft = (item: unknown): item is Draft =>
    typeof item === "object" &&
    item !== null &&
    "anchor" in item &&
    "text" in item &&
    typeof item.anchor === "string" &&
    typeof item.text === "string" &&
    item.text.trim() !== "",
  /**
   * Reads the writer's answer, or says what is wrong with it.
   * @param {string} answer - The writer's answer.
   * @param {Set<string>} free - The anchors still without a line: open and close among them must be drafted.
   * @returns {Draft[] | string} The lines, or the problem in plain words.
   */
  readDrafts = (answer: string, free: Set<string>): Draft[] | string => {
    const value = parseAnswer(answer),
      drafts = [value].flat().filter((item) => isDraft(item)),
      missing = ENDS.filter((name) => free.has(name) && !drafts.some((draft) => draft.anchor === name));
    if (!Array.isArray(value)) {
      return "it wasn't a JSON array";
    }
    if (drafts.length !== value.length) {
      return 'every item needs an "anchor" and some "text"';
    }
    if (missing.length > NONE) {
      return `it had no line anchored on ${missing.join(" or ")}`;
    }
    return drafts;
  },
  /**
   * Asks the writer for the draft a second time, naming what was wrong with the first.
   * @param {Writer} writer - The writer.
   * @param {Story} story - What happened and what is already written.
   * @param {string} problem - What was wrong with the first answer.
   * @returns {Promise<Draft[]>} The writer's lines.
   */
  askAgain = async (writer: Writer, story: Story, problem: string): Promise<Draft[]> => {
    const request = draftRequest(story),
      prompt = `${request.prompt}\n\nYour last answer couldn't be used: ${problem}. Answer again with only the JSON array.`,
      again = readDrafts(await writer.write({ ...request, prompt }), story.free);
    if (Array.isArray(again)) {
      return again;
    }
    throw new Error(`The narration ${writer.model} wrote couldn't be used: ${again}.`);
  },
  /**
   * Asks the writer for the draft, once more when the first answer can't be used, since a
   * model occasionally breaks its format.
   * @param {Writer} writer - The writer.
   * @param {Story} story - What happened and what is already written.
   * @returns {Promise<Draft[]>} The writer's lines.
   */
  askWriter = async (writer: Writer, story: Story): Promise<Draft[]> => {
    const first = readDrafts(await writer.write(draftRequest(story)), story.free);
    if (Array.isArray(first)) {
      return first;
    }
    return askAgain(writer, story, first);
  },
  /**
   * Where the line before a drafted one started, so the next line never plays before it.
   * @param {Story} story - The timeline.
   * @param {string | null} previous - Where the previous drafted line went.
   * @returns {number} Its action's start, or the film's start after open or before any line.
   */
  startOf = (story: Story, previous: string | null): number =>
    actionsOf(story.timeline).find((event) => event.id === previous)?.start ?? FILM_START,
  /**
   * Where a drafted line goes. A free anchor is taken as named. An action the writer can't
   * anchor on (it failed, is a wait, or has a line) moves to the first free action at or
   * after both it and the previous line, so the voiceover stays in order; a name the timeline
   * doesn't have, to the free action after the previous line's.
   * @param {string} name - The anchor the writer named.
   * @param {Story} story - The timeline and the free anchors.
   * @param {string | null} previous - Where the previous drafted line went.
   * @returns {string | null} The anchor's name, or null when no free anchor is left for it.
   */
  placeDraft = (name: string, story: Story, previous: string | null): string | null => {
    const free = shownActions(story.timeline).filter((event) => story.free.has(event.id)),
      named = actionsOf(story.timeline).find((event) => event.id === name),
      after = free[free.findIndex((event) => event.id === previous) + NEXT] ?? free.at(LAST);
    if (story.free.has(name)) {
      return name;
    }
    if (ENDS.includes(name)) {
      return null;
    }
    if (named) {
      const from = Math.max(named.start, startOf(story, previous));
      return free.find((event) => event.start >= from)?.id ?? null;
    }
    return after?.id ?? null;
  },
  /**
   * Why a drafted line was left out.
   * @param {string} name - The anchor the writer named.
   * @returns {string} The reason, in plain words.
   */
  leftOutBecause = (name: string): string => {
    if (ENDS.includes(name)) {
      return `${name} already has a line`;
    }
    return `no step from ${name} on is free for it`;
  },
  /**
   * Cleans a drafted line: the rules forbid dashes and exclamation marks, and a model's slip
   * shouldn't reach the voice.
   * @param {string} text - The drafted words.
   * @returns {string} The words as they will be said.
   */
  cleanText = (text: string): string => text.replaceAll(DASH, ", ").replaceAll(EXCLAMATION, ".").replaceAll(SPACES, " ").trim(),
  /**
   * Places the writer's lines on anchors, joining lines that land on the same one.
   * @param {Draft[]} drafts - The writer's lines, in order.
   * @param {Story} story - The timeline and the free anchors.
   * @param {(message: string) => void} log - Where to say what was left out.
   * @returns {Line[]} The drafted lines.
   */
  placeDrafts = (drafts: readonly Draft[], story: Story, log: (message: string) => void): Line[] => {
    const placed = new Map<string, string>();
    let previous: string | null = null;
    for (const draft of drafts) {
      const name = placeDraft(draft.anchor, story, previous),
        text = cleanText(draft.text);
      if (name === null) {
        log(`narrate: left out "${text}": ${leftOutBecause(draft.anchor)}`);
      } else {
        placed.set(name, [placed.get(name) ?? "", text].join(" ").trim());
        previous = name;
      }
    }
    return [...placed].map(([name, text]) => ({ anchor: anchorFrom(name), text }));
  },
  /**
   * Drafts the lines nobody wrote.
   * @param {Writer} writer - The writer.
   * @param {Story} story - What happened and what is already written.
   * @param {(message: string) => void} log - Where to say what was left out.
   * @returns {Promise<Line[]>} The drafted lines, on free anchors.
   */
  draft = async (writer: Writer, story: Story, log: (message: string) => void): Promise<Line[]> =>
    placeDrafts(await askWriter(writer, story), story, log);

export { draft };
