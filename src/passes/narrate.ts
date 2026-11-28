/**
 * The narrate pass: writes the script. Lines already written stay word for word: the
 * scenario's `say` lines, and every line of the saved script whose step is still there, so a
 * rebuild never redrafts what a person has heard or edited. A writer drafts the rest as one
 * voiceover, anchored on the steps it talks about, from what the timeline shows happened.
 */
import type { Anchor, Line, Script } from "#formats/script";
import type { Build, Pass, PassContext } from "#contracts/plugins";
import { ENDS, anchorName } from "#passes/narrate-prompt";
import { actionFingerprints, actionsOf, isAction, shownActions } from "#formats/events";
import type { Timeline } from "#formats/timeline";
import { draft } from "#passes/narrate-draft";

interface NarrateOptions {
  /** A BCP 47 tag for the narration. Default: the saved script's, else "en". */
  language?: string;
}

/** What drafting needs to know about the run. */
interface Story {
  audience: PassContext["audience"];
  /** The anchors still without a line, by name. */
  free: Set<string>;
  /** Lines already written, which the draft fits around. */
  kept: Line[];
  language: string;
  /** The product's name, from the brand. */
  product: string;
  timeline: Timeline;
}

const CLOSE_POSITION = Number.MAX_SAFE_INTEGER,
  DEFAULT_LANGUAGE = "en",
  NAME = "narrate",
  /** Anchors sort open first and close last; actions sit in timeline order between. */
  OPEN_POSITION = -1,
  VERSION = 4,
  /**
   * The lines the scenario's author wrote, one per action that carries a `say`.
   * @param {Timeline} timeline - The timeline.
   * @returns {Line[]} Those lines, locked.
   */
  authoredLines = (timeline: Timeline): Line[] =>
    actionsOf(timeline)
      .flatMap((event) => {
        if (typeof event.say === "string") {
          return [{ anchor: { action: event.id }, locked: true, text: event.say }];
        }
        return [];
      }),
  /**
   * The drafted lines, when there is a writer and no draft yet. The writer always writes the
   * open and close lines, so a script with both has been drafted: a step without a line was
   * skipped on purpose, and asking again would only cost a call and change the words.
   * @param {Story} story - What happened and what is already written.
   * @param {PassContext} context - The build's context: its writer and log.
   * @returns {Promise<Line[]>} The drafted lines.
   */
  draftLines = async (story: Story, context: PassContext): Promise<Line[]> => {
    if (!context.writer) {
      context.log(`${NAME}: no writer, so only the lines already written`);
      return [];
    }
    if (ENDS.every((name) => !story.free.has(name))) {
      return [];
    }
    const drafted = await draft(context.writer, story, context.log);
    return drafted;
  },
  /**
   * The anchors nobody has written a line for: open, close and every action shown working.
   * @param {Timeline} timeline - The timeline.
   * @param {Line[]} kept - The lines already written.
   * @returns {Set<string>} Their names.
   */
  freeAnchors = (timeline: Timeline, kept: readonly Line[]): Set<string> => {
    const taken = new Set(kept.map((line) => anchorName(line.anchor)));
    return new Set(["open", ...shownActions(timeline).map((event) => event.id), "close"].filter((name) => !taken.has(name)));
  },
  /**
   * What to call a saved line in the log.
   * @param {Line} line - A line from the saved script.
   * @returns {string} "locked line" for one a person locked, else "saved line".
   */
  kindOf = (line: Line): string => {
    if (line.locked === true) {
      return "locked line";
    }
    return "saved line";
  },
  /**
   * Where an anchor sorts: open first, actions in timeline order, close last.
   * @param {Anchor} anchor - The anchor.
   * @param {Timeline} timeline - The timeline.
   * @returns {number} Its position.
   */
  position = (anchor: Anchor, timeline: Timeline): number => {
    if (anchor === "open") {
      return OPEN_POSITION;
    }
    if (anchor === "close") {
      return CLOSE_POSITION;
    }
    return timeline.events.findIndex((event) => isAction(event) && event.id === anchor.action);
  },
  /**
   * Why the scenario takes a saved line's place, if it does. An action the scenario narrates
   * keeps the scenario's line, since the scenario is where that line is edited; for the same
   * reason a saved copy of a scenario line goes once the scenario says it on another step, or
   * it would be said twice.
   * @param {Line} line - A line from the saved script.
   * @param {string} name - Its anchor's name.
   * @param {Map<string, string>} authored - The scenario's lines, by anchor name.
   * @returns {string | null} Why it goes ("" when it is the scenario's own line again), or null when it stays.
   */
  scenarioProblem = (line: Line, name: string, authored: ReadonlyMap<string, string>): string | null => {
    const scenario = authored.get(name);
    if (scenario === line.text) {
      return "";
    }
    if (typeof scenario === "string") {
      return `the scenario's line "${scenario}" replaces the ${kindOf(line)} "${line.text}" on ${name}`;
    }
    if ([...authored.values()].includes(line.text)) {
      return `left out the ${kindOf(line)} "${line.text}" on ${name}: the scenario says it on another step now`;
    }
    return null;
  },
  /**
   * Why a saved line can't stay, if it can't. Its action must still be in the timeline and do
   * what the line was written for (ids are positions, so a new recording can put another step
   * there), and the scenario's own lines come first.
   * @param {Line} line - A line from the saved script.
   * @param {Map<string, string>} actions - The timeline's actions' fingerprints, by id.
   * @param {Map<string, string>} authored - The scenario's lines, by anchor name.
   * @returns {string | null} Why it goes ("" when it is the scenario's own line again), or null when it stays.
   */
  savedProblem = (line: Line, actions: ReadonlyMap<string, string>, authored: ReadonlyMap<string, string>): string | null => {
    const name = anchorName(line.anchor),
      now = actions.get(name);
    if (typeof line.anchor === "object" && typeof now !== "string") {
      return `left out the ${kindOf(line)} "${line.text}": its action ${name} is no longer in the timeline`;
    }
    if (typeof line.for === "string" && typeof now === "string" && now !== line.for) {
      return `left out the ${kindOf(line)} "${line.text}": it was written for ${line.for}, but ${name} is now ${now}`;
    }
    return scenarioProblem(line, name, authored);
  },
  /**
   * The lines already written: the scenario's, then the saved script's that still fit, locked
   * or not. Keeping drafted lines too is what lets a rebuild settle: the writer is never asked
   * again for a line the script has, so the words (and their recordings) stay put.
   * @param {Build} build - The build so far.
   * @param {(message: string) => void} log - Where to say what was left out.
   * @returns {Line[]} The lines to keep word for word.
   */
  keptLines = (build: Build, log: (message: string) => void): Line[] => {
    const authored = authoredLines(build.timeline),
      byAnchor = new Map(authored.map((line) => [anchorName(line.anchor), line.text])),
      actions = actionFingerprints(build.timeline);
    return [
      ...authored,
      ...(build.script?.lines ?? []).filter((line) => {
        const problem = savedProblem(line, actions, byAnchor);
        if (problem !== null && problem !== "") {
          log(`${NAME}: ${problem}`);
        }
        return problem === null;
      }),
    ];
  },
  /**
   * Gathers what drafting needs to know about this build.
   * @param {Build} build - The build so far.
   * @param {PassContext} context - The build's context.
   * @param {string} language - The narration's language.
   * @returns {Story} The story.
   */
  storyOf = (build: Build, context: PassContext, language: string): Story => {
    const kept = keptLines(build, context.log);
    return {
      audience: context.audience,
      free: freeAnchors(build.timeline, kept),
      kept,
      language,
      product: context.brand.name,
      timeline: build.timeline,
    };
  },
  /**
   * A line marked with what its action does, so a later recording that puts another step on
   * that id drops it rather than saying it over the wrong thing.
   * @param {Line} line - A line of the new script.
   * @param {Map<string, string>} actions - The timeline's actions' fingerprints, by id.
   * @returns {Line} The line, with `for` when it is on an action.
   */
  withFor = (line: Line, actions: ReadonlyMap<string, string>): Line => {
    const now = actions.get(anchorName(line.anchor));
    if (typeof line.anchor !== "object" || typeof now !== "string") {
      return line;
    }
    return { ...line, for: now };
  },
  /**
   * Keeps a saved recording on the same anchor that says this line's words, so the voice pass
   * doesn't say it again. The clip's own words decide, since a person may have edited the line.
   * @param {Line} line - A line of the new script.
   * @param {Line[]} saved - The saved script's lines.
   * @returns {Line} The line, with the saved recording when there is one.
   */
  withSavedAudio = (line: Line, saved: readonly Line[]): Line => {
    const { audio: _unchecked, ...bare } = line,
      match = saved.find((old) => old.audio?.text === line.text && anchorName(old.anchor) === anchorName(line.anchor));
    if (!match?.audio) {
      return bare;
    }
    return { ...bare, audio: match.audio };
  },
  /**
   * The script's lines in the order they are said, keeping recordings that still fit.
   * @param {Line[]} lines - The kept and drafted lines.
   * @param {Build} build - The build so far: its timeline and saved script.
   * @returns {Line[]} The lines.
   */
  inOrder = (lines: readonly Line[], build: Build): Line[] => {
    const actions = actionFingerprints(build.timeline);
    return lines
      .toSorted((left, right) => position(left.anchor, build.timeline) - position(right.anchor, build.timeline))
      .map((line) => withFor(withSavedAudio(line, build.script?.lines ?? []), actions));
  },
  /**
   * Writes the script: the lines already written, and a writer's draft of the rest.
   * @param {NarrateOptions} options - The narration's language.
   * @returns {Pass} The pass.
   */
  narrate = (options: NarrateOptions = {}): Pass => ({
    name: NAME,
    run: async (build, context) => {
      const language = options.language ?? build.script?.language ?? DEFAULT_LANGUAGE,
        story = storyOf(build, context, language),
        drafted = await draftLines(story, context),
        lines = inOrder([...story.kept, ...drafted], build),
        script: Script = { language, lines, timeline: build.timeline.id, version: 1 };
      context.log(`${NAME}: ${String(lines.length)} lines, ${String(drafted.length)} drafted`);
      return { ...build, script };
    },
    settings: { language: options.language ?? null },
    uses: ["audience", "brand.name", "writer"],
    version: VERSION,
  });

export { narrate };
export type { NarrateOptions, Story };
