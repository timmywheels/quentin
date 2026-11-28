/**
 * Every way to extend Quentin, in three kinds:
 *
 * - Adapters do I/O with something outside: Surface, Voice, Renderer, Sink, and the
 *   models (models.ts). Swap a vendor by swapping its adapter.
 * - Passes are transforms. Middleware wraps the live run (every decision and action goes
 *   through it); a Pass rebuilds the film from the saved timeline. Add, reorder, replace.
 * - Presets are a look: a named list of passes, with no code of their own. The canvas and text
 *   styles are options of the cut pass in that list.
 *
 * Directors sit between: a strategy for choosing actions, built on a model, on a list of
 * steps, on a saved timeline (replay), or on a person.
 */
import type { Action, ActionEvent, AssetRef, DecidedBy, Judgment, Ms, Point, Rect, Screen, Size, Timeline } from "#formats/timeline";
import type { Judge, Writer } from "#contracts/models";
import type { Composition } from "#formats/composition";
import type { Script } from "#formats/script";

/** Where adapters and passes keep files: screenshots, footage, voice clips, renders. */
interface Store {
  /** Reads a stored file. */
  get: (asset: AssetRef) => Promise<Uint8Array>;
  /** A local path to the file, for tools that only take paths (ffmpeg). */
  path: (asset: AssetRef) => string;
  /** Stores bytes under a name, relative to the store's root. */
  put: (name: string, bytes: Uint8Array) => Promise<AssetRef>;
  /** Moves a file a tool wrote (a recording) into the store. */
  take: (name: string, file: string) => Promise<AssetRef>;
}

/** What a surface reports about an action it performed. */
interface Performed {
  /**
   * When the surface acted, once it had reached the target (a mouse glides first): the
   * action's start on the timeline, so the drawn click lands with the real one. Absent: when
   * the action was asked for.
   */
  at?: Ms;
  /** Where the pointer landed. */
  pointer?: Point;
  /** Where the target was. */
  rect?: Rect;
}

/** The thing being filmed: a browser, a phone, a desktop app. Records itself; draws nothing. */
interface Surface {
  act: (action: Action) => Promise<Performed>;
  /**
   * The actions it can do. A director is never offered the others, and a scenario with a
   * scripted step outside them is refused before recording. Without "wait", the recorder
   * holds on the end state with a timer of its own.
   */
  readonly actions: readonly Action["kind"][];
  readonly kind: string;
  /** Milliseconds since `open` started the clock. */
  now: () => Ms;
  /** Opens the url, starts recording and starts the one clock every event is timed on. */
  open: (url: string) => Promise<void>;
  read: (store: Store) => Promise<Screen>;
  /** Waits until the screen has answered the last action. */
  settle: () => Promise<void>;
  /**
   * The files an upload may choose, by their names in the surface's uploads folder: the only
   * files a director is offered. Left out: none.
   */
  uploads?: () => Promise<string[]>;
  /**
   * Stops recording and stores the footage. Also called after a failed run, to clean up. A
   * timeline always names its footage, so a surface that records no video still stores a
   * file; only the video renderers read it.
   */
  stop: (store: Store) => Promise<AssetRef>;
  readonly viewport: Size;
}

/** Everything a director knows when it chooses. */
interface Turn {
  actions: readonly Action["kind"][];
  goal: string;
  history: ActionEvent[];
  /** Controls never to touch, matched against a control's name. */
  never: RegExp[];
  outcome: string;
  screen: Screen;
  /** The files an upload may choose, by name: the surface's `uploads`, read when it opened. */
  uploads: readonly string[];
  /** What to type, by name: a judge can't write, so it chooses from these. */
  values: Record<string, string>;
}

type Decision =
  | { action: Action; by: DecidedBy; judgment?: Judgment; kind: "act"; say?: string; why: string }
  | { evidence: string; judgment?: Judgment; kind: "done" }
  | { kind: "stuck"; reason: string };

interface Director {
  decide: (turn: Turn) => Promise<Decision>;
}

/**
 * Wraps the live run. `decide` sees each decision (fall back to another director when a
 * judge is unsure); `act` sees each action before the surface does (refuse a domain or a
 * never-listed control, hand over to a person, retry). Either may be left out.
 */
interface Middleware {
  act?: (action: Action, turn: Turn, next: (action: Action) => Promise<Performed>) => Promise<Performed>;
  decide?: (turn: Turn, next: (turn: Turn) => Promise<Decision>) => Promise<Decision>;
  name: string;
}

interface Voice {
  /** Part of every clip's cache key: a different voice is a different recording. */
  readonly id: string;
  /** Says the lines as one take (so they sound like one person) and stores a clip per line. */
  speak: (lines: string[], store: Store) => Promise<{ asset: AssetRef; ms: Ms }[]>;
}

/** The brand as passes see it: its logo and fonts copied into the project's store. */
interface Brand {
  fonts?: AssetRef[];
  logo?: AssetRef;
  name: string;
}

/** What a build has so far. A pass returns it with its part added or changed. */
interface Build {
  composition?: Composition;
  script?: Script;
  timeline: Timeline;
}

interface PassContext {
  audience: "external" | "internal";
  brand: Brand;
  judge?: Judge;
  /** Progress for the person running the build. */
  log: (message: string) => void;
  store: Store;
  voice?: Voice;
  writer?: Writer;
}

/** A part of the context a pass can read, and so a part of its cache key. */
type ContextPart = "audience" | "brand.fonts" | "brand.logo" | "brand.name" | "judge" | "voice" | "writer";

interface Pass {
  name: string;
  run: (build: Build, context: PassContext) => Promise<Build>;
  /**
   * The parts of the context this pass reads. Only these are in its cache key, so a new voice
   * doesn't redraft the narration. Left out: every part, which is always safe.
   */
  uses?: readonly ContextPart[];
  /**
   * The options that shape this pass's output, as JSON (patterns as their source). Part of
   * the cache key: change a zoom or a typing speed and the pass runs again. A pass that brings
   * its own model or service puts that one's id here, so swapping it re-runs the pass.
   */
  settings?: unknown;
  /**
   * Bump when the same input should give a different output. With the inputs' hashes it
   * makes the cache key, so an unchanged pass is skipped and a re-render costs nothing.
   */
  version: number;
}

/**
 * A look: a name and its passes, in order. The canvas and text styles are the cut pass's
 * options, so they live there, once: the film's composition carries them.
 */
interface Preset {
  name: string;
  passes: Pass[];
}

interface Renderer {
  /** What it can make: "mp4", "gif", "vtt", "md". */
  readonly formats: readonly string[];
  /**
   * Makes one format and stores it under `renderName(build.timeline.id, format)` (from
   * quentin/plugin), where `publish` finds it later; any other name fails the render. Files
   * an output needs beside it go in `renders/<id>/`, linked from it (see `companionsOf`).
   */
  render: (build: Build, format: string, store: Store) => Promise<AssetRef>;
}

interface Output {
  asset: AssetRef;
  format: string;
}

interface Sink {
  /** Sends the outputs, read from the store they were rendered into. */
  publish: (outputs: Output[], about: { timeline: string; title: string }, store: Store) => Promise<{ url: string }>;
}

export type {
  Brand,
  Build,
  ContextPart,
  Decision,
  Director,
  Middleware,
  Output,
  Pass,
  PassContext,
  Performed,
  Preset,
  Renderer,
  Sink,
  Store,
  Surface,
  Turn,
  Voice,
};
