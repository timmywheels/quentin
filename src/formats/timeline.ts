/**
 * The Timeline: what happened in the product, on one clock. It is the source a film is
 * compiled from, and the file you commit. Everything after it (script, voice, cut,
 * captions, the video itself) can be rebuilt from it without touching the app again.
 *
 * Two rules keep it re-renderable:
 * - Surfaces draw nothing. The cursor, clicks and zooms are added at render time, so the
 *   timeline records where things were (rects, pointer, viewport) rather than baking them in.
 * - One clock. Every time is milliseconds since the surface started recording, so the
 *   footage and the events never need lining up afterwards.
 */

const TIMELINE_VERSION = 1;

/** Milliseconds. On a timeline, since the surface started recording. */
type Ms = number;

/** A point in pixels, from the top left. */
interface Point {
  left: number;
  top: number;
}

/** A box in pixels, from the top left. */
interface Rect {
  height: number;
  left: number;
  top: number;
  width: number;
}

interface Size {
  height: number;
  width: number;
}

/** A file beside the timeline, by relative path, with a hash so caches know when it changed. */
interface AssetRef {
  path: string;
  sha256: string;
}

/**
 * How an action names what it acts on. By role and accessible name when the surface can
 * read them (most web and native screens); by position when it can't (a canvas, a game).
 */
type Target = { name: string; nth?: number; role: string } | { point: Point };

/** One control on a screen, with where it was. */
interface Control {
  name: string;
  nth: number;
  rect: Rect;
  role: string;
}

/** A screen as it was read before an action: what the director saw, and what replay compares. */
interface Screen {
  controls: Control[];
  /**
   * The control with keyboard focus, which Enter or Space would press. Null when nothing has
   * focus or the surface can't tell; absent from timelines recorded before surfaces said.
   */
  focused?: Pick<Control, "name" | "role"> | null;
  screenshot: AssetRef;
  /** The screen as text (an accessibility snapshot), for models and diffs. */
  text: string;
  /** Where the surface was: a URL path, or a screen name on a phone. */
  where: string;
}

/**
 * What a director can ask a surface to do. A new capability is a new member here.
 * - `point`: the pointer goes to a control and rests there, pressing nothing: "look here".
 * - `wait`: `ms` passes; with `until`, it ends as soon as that control is on screen, and
 *   fails when it isn't there within `ms` (work that takes a while, such as reading a file).
 */
type Action =
  | { kind: "click"; target: Target }
  | { kind: "point"; target: Target }
  | { kind: "press"; key: string }
  | { kind: "scroll"; pixels: number }
  | { kind: "type"; target: Target; text: string }
  | { file: string; kind: "upload"; target: Target }
  | { kind: "wait"; ms: Ms; until?: Exclude<Target, { point: Point }> };

/** Who decided an action: so a reviewer can tell a model's pick from a script's or a person's. */
type DecidedBy = { kind: "human" | "replay" | "script" } | { kind: "judge" | "writer"; model: string };

/**
 * A model's typed answer with its confidence. Kept on the timeline so a threshold can be
 * re-applied later and shaky steps can be found without asking the model again.
 */
interface Judgment {
  answer: boolean | string;
  model: string;
  probability: number;
  question: string;
}

/** The surface opened a page or app. Setup, not part of the story. */
interface OpenEvent {
  kind: "open";
  /** When the first screen had settled (loaded, animated in): footage before it isn't shown. */
  ready?: Ms;
  start: Ms;
  url: string;
}

/** One thing the director did, with where it happened and how it went. */
interface ActionEvent {
  action: Action;
  /** The screen the director saw when it chose: a key of the timeline's screens. */
  before: string;
  by: DecidedBy;
  end: Ms;
  error?: string;
  /** Stable within the timeline: script lines and compositions point at it. */
  id: string;
  /** The judgment behind the pick, when a judge made it. */
  judgment?: Judgment;
  kind: "action";
  ok: boolean;
  /** Where the pointer landed. The renderer draws the cursor travelling to it. */
  pointer?: Point;
  /** Where the target was when acted on; absent for actions with no target. */
  rect?: Rect;
  /** The line the scenario's author wrote for this action: narrated as written, never redrafted. */
  say?: string;
  start: Ms;
  /** What it was for, in a few plain words: what the narration explains. */
  why: string;
}

/** A person took over (a sign-in with a code) or the director left a note. */
interface NoteEvent {
  kind: "note";
  start: Ms;
  text: string;
}

type TimelineEvent = ActionEvent | NoteEvent | OpenEvent;

interface Timeline {
  /** When the surface stopped recording: how long the footage runs, on this clock. */
  end: Ms;
  events: TimelineEvent[];
  /** The raw recording. A cache: missing, a replay director films it again from the events. */
  footage?: AssetRef;
  goal: string;
  /** Stable name: the file's name and the films' names. */
  id: string;
  outcome: string;
  recordedAt: string;
  /** Whether the outcome was reached, and the independent check that says so. */
  result: { check?: Judgment; reached: boolean };
  screens: Record<string, Screen>;
  surface: { kind: string; viewport: Size };
  /** The scenario's title: the guide's heading and the stage's words. Absent: the goal stands in. */
  title?: string;
  /**
   * The values this run typed, by name (secrets left out): a replay swaps each for the value
   * of the same name its own run made, in typed text and target names.
   */
  values?: Record<string, string>;
  version: typeof TIMELINE_VERSION;
}

export { TIMELINE_VERSION };
export type {
  Action,
  ActionEvent,
  AssetRef,
  Control,
  DecidedBy,
  Judgment,
  Ms,
  NoteEvent,
  OpenEvent,
  Point,
  Rect,
  Screen,
  Size,
  Target,
  Timeline,
  TimelineEvent,
};
