/**
 * Which footage the film plays, and how fast. Keeps a lead-in, every action that worked
 * (from just before it starts to when it ends) and a tail; drops the director's thinking
 * time, failed actions and waits; plays long typing fast; then holds frames where the
 * narration needs longer than the footage gives it.
 *
 * Spans and pieces are on the footage's (source) clock; clips and holds on the film's.
 */
import type { ActionEvent, Ms, Timeline } from "#formats/timeline";
import type { Clip, HoldClip, PlayClip } from "#formats/composition";
import { footageAt, outputTime } from "#core/clock";
import { clipLength } from "#formats/validate";
import { shownActions } from "#formats/events";

/** A stretch of footage, on the source clock. */
interface Span {
  from: Ms;
  to: Ms;
}

/** A kept stretch of footage and the speed it plays at. */
interface Piece extends Span {
  rate: number;
}

/** A frame held for a while, at a moment of the film as it was before any holds. */
interface Hold {
  at: Ms;
  duration: Ms;
}

/** A timeline's kept actions: never empty, so there is always a first and a last. */
type Kept = readonly [ActionEvent, ...ActionEvent[]];

/** Before the first action, so the viewer sees where we start before anything moves. */
const LEAD_IN = 800,
  /** Before each action, so the cursor is seen arriving rather than appearing mid-click. */
  LEAD = 250,
  /** After the last action, so the result stays on screen once the work is done. */
  TAIL = 1500,
  /** Typing longer than this plays fast: a viewer needs to see what was typed, not every key. */
  LONG_TYPING = 1000,
  /*
   * A footage clock is good to a frame or two (Playwright's video runs at 25fps), so the frame
   * at an action's moment may already show its answer. A hold shows a frame from this much
   * before, still the screen the line talks about.
   */
  HOLD_EARLY = 120,
  NORMAL_RATE = 1,
  FOOTAGE_START = 0,
  FILM_START = 0,
  LAST = -1,
  PREVIOUS = 1,
  /**
   * The actions worth showing, refusing a timeline that has none.
   * @param {Timeline} timeline - The timeline.
   * @returns {Kept} The actions that worked, in order.
   */
  keptActions = (timeline: Timeline): Kept => {
    const [first, ...rest] = shownActions(timeline);
    if (!first) {
      throw new Error(`Timeline "${timeline.id}" has no action that worked, so there is nothing to show.`);
    }
    return [first, ...rest];
  },
  /**
   * The last of the kept actions.
   * @param {Kept} actions - The kept actions.
   * @returns {ActionEvent} The last one.
   */
  lastOf = (actions: Kept): ActionEvent => {
    const [first] = actions;
    return actions.at(LAST) ?? first;
  },
  /**
   * The footage worth keeping, before merging: a lead-in, each action from just before it
   * starts to when it ends, and a tail. Everything between is cut. Nothing plays before the
   * first screen was ready (it may still be loading or fading in) or past the end of the
   * recording, where there is no footage.
   * @param {Kept} actions - The kept actions, in order.
   * @param {Span} recorded - The footage that may play: from when the first screen was ready to when recording stopped.
   * @returns {Span[]} The spans, possibly overlapping, none empty.
   */
  keptSpans = (actions: Kept, recorded: Span): Span[] => {
    const [first] = actions,
      last = lastOf(actions);
    return [
      { from: first.start - LEAD_IN, to: first.start },
      ...actions.map((action) => ({ from: action.start - LEAD, to: action.end })),
      { from: last.end, to: last.end + TAIL },
    ]
      .map((span) => ({ from: Math.max(span.from, recorded.from), to: Math.min(span.to, recorded.to) }))
      .filter((span) => span.to > span.from);
  },
  /**
   * Joins spans that overlap or touch, so no moment of footage plays twice.
   * @param {Span[]} spans - Spans in any order.
   * @returns {Span[]} Separate spans, in order.
   */
  merge = (spans: readonly Span[]): Span[] => {
    const merged: Span[] = [];
    for (const span of spans.toSorted((left, right) => left.from - right.from)) {
      const previous = merged.at(LAST);
      if (previous && span.from <= previous.to) {
        previous.to = Math.max(previous.to, span.to);
      } else {
        merged.push({ from: span.from, to: span.to });
      }
    }
    return merged;
  },
  /**
   * How fast the footage plays from a moment on.
   * @param {Ms} from - Where a piece starts, on the source clock.
   * @param {Span[]} fast - The long typing.
   * @param {number} typingRate - How fast long typing plays.
   * @returns {number} The typing rate inside long typing, otherwise normal speed.
   */
  rateFrom = (from: Ms, fast: readonly Span[], typingRate: number): number => {
    if (fast.some((typing) => from >= typing.from && from < typing.to)) {
      return typingRate;
    }
    return NORMAL_RATE;
  },
  /**
   * Cuts a span where long typing starts or stops, each piece at its own speed.
   * @param {Span} span - A kept span.
   * @param {Span[]} fast - The long typing.
   * @param {number} typingRate - How fast long typing plays.
   * @returns {Piece[]} The span's pieces, in order, covering it exactly.
   */
  piecesOf = (span: Span, fast: readonly Span[], typingRate: number): Piece[] => {
    const inside = fast.flatMap((typing) => [typing.from, typing.to]).filter((moment) => moment > span.from && moment < span.to),
      ends = [...new Set(inside), span.to].toSorted((left, right) => left - right),
      pieces: Piece[] = [];
    let { from } = span;
    for (const to of ends) {
      pieces.push({ from, rate: rateFrom(from, fast, typingRate), to });
      from = to;
    }
    return pieces;
  },
  /**
   * A piece as a clip, leaving the rate out at normal speed.
   * @param {Piece} piece - A kept piece of footage.
   * @returns {PlayClip} The clip, at the film's start until it is put in line.
   */
  playOf = (piece: Piece): PlayClip => {
    if (piece.rate === NORMAL_RATE) {
      return { at: FILM_START, from: piece.from, to: piece.to };
    }
    return { at: FILM_START, from: piece.from, rate: piece.rate, to: piece.to };
  },
  /**
   * Puts clips back to back on the film's clock, each starting where the last one ended.
   * Lengths come from `clipLength`, the same sum `checkComposition` makes, so they agree exactly.
   * @param {Clip[]} clips - Clips in the order they play; their `at` is replaced.
   * @returns {Clip[]} The same clips, timed.
   */
  inLine = <Each extends Clip>(clips: readonly Each[]): Each[] => {
    const timed: Each[] = [];
    let at = FILM_START;
    for (const clip of clips) {
      timed.push({ ...clip, at });
      at += clipLength(clip);
    }
    return timed;
  },
  /**
   * The footage the film plays, before any holds: kept spans at their speeds, back to back.
   * @param {Kept} actions - The kept actions, in order.
   * @param {number} typingRate - How fast long typing plays.
   * @param {Span} recorded - The footage that may play: from when the first screen was ready to when recording stopped.
   * @returns {PlayClip[]} The clips.
   */
  playClips = (actions: Kept, typingRate: number, recorded: Span): PlayClip[] => {
    const fast = actions
      .filter((action) => action.action.kind === "type" && action.end - action.start > LONG_TYPING)
      .map((action) => ({ from: action.start, to: action.end }));
    return inLine(merge(keptSpans(actions, recorded)).flatMap((span) => piecesOf(span, fast, typingRate).map((piece) => playOf(piece))));
  },
  /**
   * When a run of clips ends on the film's clock.
   * @param {Clip[]} clips - Clips back to back.
   * @returns {Ms} The end of the last one, or the film's start when there are none.
   */
  endOf = (clips: readonly Clip[]): Ms => {
    const last = clips.at(LAST);
    if (!last) {
      return FILM_START;
    }
    return last.at + clipLength(last);
  },
  /**
   * Splits a clip in two at a film moment strictly inside it, so a hold can go between.
   * @param {PlayClip} clip - A clip.
   * @param {Ms} at - A moment on the film's clock, before holds.
   * @returns {PlayClip[]} The clip, or its two halves.
   */
  splitAt = (clip: PlayClip, at: Ms): PlayClip[] => {
    const middle = footageAt(clip, at);
    if (at <= clip.at || at >= endOf([clip])) {
      return [clip];
    }
    return [
      { ...clip, to: middle },
      { ...clip, at, from: middle },
    ];
  },
  /**
   * Where the unbroken footage a clip belongs to starts: clips split only by speed run on.
   * @param {PlayClip[]} plays - The footage, before holds.
   * @param {PlayClip} clip - One of them.
   * @returns {Ms} The source time the run starts at.
   */
  runFrom = (plays: readonly PlayClip[], clip: PlayClip): Ms => {
    const previous = plays[plays.indexOf(clip) - PREVIOUS];
    if (!previous || previous.to !== clip.from) {
      return clip.from;
    }
    return runFrom(plays, previous);
  },
  /**
   * The frame a hold shows: a little before its moment, never before the unbroken footage it
   * falls in, since the footage before that was cut.
   * @param {PlayClip[]} plays - The footage, before holds.
   * @param {PlayClip} clip - The clip the hold's moment falls in.
   * @param {Ms} at - The hold's moment on the film, before holds.
   * @returns {Ms} The frame, on the footage's clock.
   */
  heldFrame = (plays: readonly PlayClip[], clip: PlayClip, at: Ms): Ms =>
    Math.max(runFrom(plays, clip), footageAt(clip, at) - HOLD_EARLY),
  /**
   * A hold inside the footage, moved to the moment of the frame it shows, so the footage plays
   * on from the held frame: nothing after it shows early, then vanishes into the hold.
   * @param {PlayClip[]} plays - The footage, before holds.
   * @param {PlayClip} clip - The clip the hold's moment falls in.
   * @param {Hold} hold - The hold, at a film moment before holds.
   * @returns {HoldClip} The hold as a clip, at its film moment before holds.
   */
  movedHold = (plays: readonly PlayClip[], clip: PlayClip, hold: Hold): HoldClip => {
    const frame = heldFrame(plays, clip, hold.at);
    return { at: outputTime(plays, frame) ?? hold.at, duration: hold.duration, hold: frame };
  },
  /**
   * Where a hold goes and the frame it shows; a hold past the footage stays there and shows
   * the last frame.
   * @param {PlayClip[]} plays - The footage, before holds.
   * @param {Hold} hold - A hold, at a film moment before holds.
   * @param {Ms} lastFrame - The footage's last frame.
   * @returns {HoldClip} The hold as a clip, at its film moment before holds.
   */
  heldClip = (plays: readonly PlayClip[], hold: Hold, lastFrame: Ms): HoldClip => {
    const clip = plays.find((candidate) => hold.at >= candidate.at && hold.at < endOf([candidate]));
    if (!clip) {
      return { at: hold.at, duration: hold.duration, hold: lastFrame };
    }
    return movedHold(plays, clip, hold);
  },
  /**
   * The film's clips: the footage, cut where holds go, each hold showing the frame on screen
   * just before its moment (the last frame, for a hold at the end), all back to back.
   * @param {PlayClip[]} plays - The footage, before holds.
   * @param {Hold[]} holds - The holds, at film moments before holds.
   * @returns {Clip[]} The clips, timed.
   */
  withHolds = (plays: readonly PlayClip[], holds: readonly Hold[]): Clip[] => {
    const lastFrame = plays.at(LAST)?.to ?? FOOTAGE_START,
      held = holds.map((hold) => heldClip(plays, hold, lastFrame));
    let pieces: PlayClip[] = [...plays];
    for (const hold of held) {
      pieces = pieces.flatMap((clip) => splitAt(clip, hold.at));
    }
    // The sort is stable and holds come first, so a hold plays before the footage starting at its moment.
    return inLine<Clip>([...held, ...pieces].toSorted((left, right) => left.at - right.at));
  };

export { endOf, keptActions, lastOf, merge, playClips, withHolds };
export type { Hold, Kept, Span };
