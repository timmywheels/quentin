/**
 * The Script: the narration, tied to the timeline's actions. Its own file because people
 * edit it. A writer drafts it; a person can change any line and lock it, and a later build
 * keeps locked lines word for word instead of drafting them again.
 */
import type { AssetRef, Ms } from "#formats/timeline";

const SCRIPT_VERSION = 1;

/** Where a line starts: on an action (by id), before the first one, or after the last. */
type Anchor = "close" | "open" | { action: string };

/** A line once a voice has said it. */
interface Spoken {
  asset: AssetRef;
  ms: Ms;
  /** The words the clip says: a line whose text has changed since needs saying again. */
  text: string;
  /** The voice's id: a different voice is a different recording. */
  voice: string;
}

interface Line {
  anchor: Anchor;
  /** Filled in by the voice pass. */
  audio?: Spoken;
  /**
   * What the anchored action did when the line was written (`actionFingerprint`: its kind and
   * target, not what it typed). Action ids are positions, so after a new recording a line whose
   * action now does something else is dropped rather than said over the wrong step.
   */
  for?: string;
  /** Written or edited by a person: never redrafted. */
  locked?: boolean;
  text: string;
}

interface Script {
  language: string;
  lines: Line[];
  /** The id of the timeline it narrates. */
  timeline: string;
  version: typeof SCRIPT_VERSION;
}

export { SCRIPT_VERSION };
export type { Anchor, Line, Script, Spoken };
