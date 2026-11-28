/**
 * When each script line is said on the cut film, and what that puts on it: a caption, the
 * voice, a chapter. A line on an action leads it, the way a person narrates a demo: it is
 * said over the screen before the action, and the action starts just before the line ends.
 * When the line needs longer than the footage gives it, the picture holds on a frame from
 * just before the action, which pushes everything after it later. Holds come only before an
 * action; the one exception is the end, where a closing line may hold the last screen.
 *
 * Due times are on the film's clock before any holds; `at` times include them.
 */
import type { ActionEvent, Ms, Timeline } from "#formats/timeline";
import type { Anchor, Line, Script } from "#formats/script";
import type { AudioClip, Caption, Chapter, PlayClip } from "#formats/composition";
import { BREATH, place } from "#passes/cut-place";
import type { Cue, Placed } from "#passes/cut-place";
import type { Hold, Kept } from "#passes/cut-footage";
import { actionsOf } from "#formats/events";
import { checkScript } from "#formats/validate";
import { lastOf } from "#passes/cut-footage";
import { nearestOutputTime } from "#core/clock";

/** The kept footage, as the script needs it. */
interface Footage {
  /** Where the footage ends on the film, before holds. */
  end: Ms;
  /** The kept actions: a line waits for the one before its own; the closing line comes after the last. */
  kept: Kept;
  plays: readonly PlayClip[];
}

/** The script's lines on the film, and the holds that make room for them. */
interface Narration {
  audio: AudioClip[];
  captions: Caption[];
  chapters: Chapter[];
  holds: Hold[];
}

/** What the script needs from the cut footage to know when its lines are due. */
interface Moments {
  actions: ReadonlyMap<string, ActionEvent>;
  /** When the closing line is due. */
  close: Ms;
  kept: Kept;
  plays: readonly PlayClip[];
}

/** After the last action ends, before the closing line: the viewer sees the result, then hears the wrap-up. */
const SETTLE = 500,
  /** An unvoiced caption stays up long enough to read: about 180 words a minute, and never a flash. */
  MS_PER_WORD = 330,
  SHORTEST_READ = 2200,
  FILM_START = 0,
  NO_TIME = 0,
  NO_PROBLEMS = 0,
  FIRST = 0,
  SECOND = 1,
  LAST = -1,
  CAPTION_STYLE = "caption",
  /**
   * How long a caption with no voice stays up: long enough to read.
   * @param {string} text - The line.
   * @returns {Ms} The reading time.
   */
  readingMs = (text: string): Ms => {
    const words = text.split(/\s+/u).filter((word) => word !== "").length;
    return Math.max(SHORTEST_READ, words * MS_PER_WORD);
  },
  /**
   * How long a line takes: its recording when voiced, its reading time when not.
   * @param {Line} line - A script line.
   * @returns {Ms} The time it needs.
   */
  speakingMs = (line: Line): Ms => line.audio?.ms ?? readingMs(line.text),
  /**
   * The action a line is anchored on.
   * @param {Anchor} anchor - The line's anchor.
   * @param {Moments} moments - The kept footage and the timeline's actions.
   * @returns {ActionEvent | null} The action, or null for the open and close lines.
   */
  actionOf = (anchor: Anchor, moments: Moments): ActionEvent | null => {
    if (typeof anchor === "string") {
      return null;
    }
    return moments.actions.get(anchor.action) ?? null;
  },
  /**
   * When a line is due: the film's start, its action's moment, or just after the last action.
   * A line on an action that was cut (it failed, or was a wait) is due when the film resumes.
   * @param {ActionEvent | null} action - The line's action, if any.
   * @param {Anchor} anchor - The line's anchor.
   * @param {Moments} moments - The kept footage and the timeline's actions.
   * @returns {Ms} The film time, before any holds.
   */
  dueOf = (action: ActionEvent | null, anchor: Anchor, moments: Moments): Ms => {
    if (action) {
      return nearestOutputTime(moments.plays, action.start);
    }
    if (anchor === "close") {
      return moments.close;
    }
    return FILM_START;
  },
  /**
   * The earliest a line on an action may start: once the kept action before it has played
   * out, so the line talks about the screen the viewer is looking at.
   * @param {ActionEvent | null} action - The line's action, if any.
   * @param {Moments} moments - The kept footage and the timeline's actions.
   * @returns {Ms} The film time, before any holds; the film's start for the first action or none.
   */
  readyOf = (action: ActionEvent | null, moments: Moments): Ms => {
    const before = moments.kept.filter((kept) => action !== null && kept.end <= action.start).at(LAST);
    if (!before) {
      return FILM_START;
    }
    return nearestOutputTime(moments.plays, before.end);
  },
  /**
   * A line with when it is due.
   * @param {Line} line - A script line.
   * @param {Moments} moments - The kept footage and the timeline's actions.
   * @returns {Cue} Its cue.
   */
  cueOf = (line: Line, moments: Moments): Cue => {
    const action = actionOf(line.anchor, moments);
    return { action, due: dueOf(action, line.anchor, moments), line, ms: speakingMs(line), ready: readyOf(action, moments) };
  },
  /**
   * The script's lines with when each is due, refusing a line on an action the timeline lacks.
   * @param {Script} script - The script.
   * @param {Timeline} timeline - The timeline it narrates.
   * @param {Moments} moments - The kept footage and the timeline's actions.
   * @returns {Cue[]} One cue per line, by due time; lines due together keep the script's order.
   */
  cuesOf = (script: Script, timeline: Timeline, moments: Moments): Cue[] => {
    const problems = checkScript(script, timeline);
    if (problems.length > NO_PROBLEMS) {
      throw new Error(problems.join(" "));
    }
    return script.lines.map((line) => cueOf(line, moments)).toSorted((left, right) => left.due - right.due);
  },
  /**
   * A last hold when the final line outlasts the footage, so the film never ends mid-sentence.
   * @param {Placed[]} placed - The lines, placed.
   * @param {Ms} playsEnd - Where the footage ends, before holds.
   * @param {Ms} shift - The total of the holds already added.
   * @returns {Hold[]} The closing hold, or none when the footage is long enough.
   */
  closingHold = (placed: readonly Placed[], playsEnd: Ms, shift: Ms): Hold[] => {
    const lastWord = Math.max(FILM_START, ...placed.map((line) => line.at + line.ms)),
      needed = lastWord + BREATH - (playsEnd + shift);
    if (needed > NO_TIME) {
      return [{ at: playsEnd, duration: needed }];
    }
    return [];
  },
  /**
   * A line as a caption, up for as long as the line takes.
   * @param {Placed} placed - A placed line.
   * @returns {Caption} The caption.
   */
  captionOf = (placed: Placed): Caption => ({ at: placed.at, duration: placed.ms, style: CAPTION_STYLE, text: placed.line.text }),
  /**
   * A voiced line's recording, at the line's moment.
   * @param {Placed} placed - A placed line.
   * @returns {AudioClip[]} The clip, or none for a line with no voice.
   */
  audioOf = (placed: Placed): AudioClip[] => {
    if (!placed.line.audio) {
      return [];
    }
    return [{ asset: placed.line.audio.asset, at: placed.at, kind: "voice" }];
  },
  /**
   * One chapter per action a line is anchored on, titled by what the action was for. A
   * second line on the same action continues its chapter rather than repeating the title.
   * @param {Placed[]} placed - The placed lines, in order.
   * @returns {Chapter[]} The chapters, in order.
   */
  chaptersOf = (placed: readonly Placed[]): Chapter[] => {
    const seen = new Set<string>(),
      chapters: Chapter[] = [];
    for (const { action, at } of placed) {
      if (action && !seen.has(action.id)) {
        seen.add(action.id);
        chapters.push({ at, title: `${action.why.charAt(FIRST).toUpperCase()}${action.why.slice(SECOND)}` });
      }
    }
    return chapters;
  },
  /**
   * Places a script on the cut footage.
   * @param {Script} script - The script.
   * @param {Timeline} timeline - The timeline it narrates.
   * @param {Footage} footage - The kept footage.
   * @returns {Narration} The captions, voice and chapters, and the holds that make room for them.
   */
  narrationOf = (script: Script, timeline: Timeline, footage: Footage): Narration => {
    const actions = new Map(actionsOf(timeline).map((event) => [event.id, event])),
      close = nearestOutputTime(footage.plays, lastOf(footage.kept).end + SETTLE),
      { holds, placed, shift } = place(cuesOf(script, timeline, { actions, close, kept: footage.kept, plays: footage.plays }));
    return {
      audio: placed.flatMap((line) => audioOf(line)),
      captions: placed.map((line) => captionOf(line)),
      chapters: chaptersOf(placed),
      holds: [...holds, ...closingHold(placed, footage.end, shift)],
    };
  },
  /**
   * Places the build's script on the cut footage, when it has one yet.
   * @param {Script | undefined} script - The script, if any.
   * @param {Timeline} timeline - The timeline it narrates.
   * @param {Footage} footage - The kept footage.
   * @returns {Narration} The narration; nothing at all without a script.
   */
  placeScript = (script: Script | undefined, timeline: Timeline, footage: Footage): Narration => {
    if (!script) {
      return { audio: [], captions: [], chapters: [], holds: [] };
    }
    return narrationOf(script, timeline, footage);
  };

export { placeScript, readingMs };
