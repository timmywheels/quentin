/**
 * The shapes the ffmpeg renderer's parts pass between them: the plan a render is built from,
 * its inputs, and the layers its filter graph is stacked from.
 */
import type { Composition, Overlay } from "#formats/composition";
import type { AssetRef } from "#formats/timeline";

type Format = "gif" | "mp4" | "webm";

/** What a render is built from: the composition, where its files are, and what to make. */
interface Plan {
  composition: Composition;
  format: Format;
  /** Where the store keeps an asset on disk. */
  path: (asset: AssetRef) => string;
  /** The scratch folder holding the work files (`workFiles`), by their `WORK` names. */
  work: string;
}

/** One ffmpeg input: its arguments, and what it is, to look its index up by. */
interface Input {
  args: string[];
  role: string;
}

/** A render: the plan, the quality, and where ffmpeg writes the film. */
interface Job extends Plan {
  /** Constant rate factor: lower is better and bigger. Null for the format's default. */
  crf: number | null;
  output: string;
}

/**
 * A layer of the picture: given the label it reads and the label it writes, its statement(s).
 * Labels it needs inside are its output label plus a letter, so they never clash.
 */
type Layer = (input: string, output: string) => string;

type CameraOverlay = Extract<Overlay, { kind: "camera" }>;
type HighlightOverlay = Extract<Overlay, { kind: "highlight" }>;
type RippleOverlay = Extract<Overlay, { kind: "ripple" }>;
type ImageOverlay = Extract<Overlay, { kind: "image" }>;
type RedactOverlay = Extract<Overlay, { kind: "redact" }>;
type TextOverlay = Extract<Overlay, { kind: "text" }>;

export type { CameraOverlay, Format, HighlightOverlay, ImageOverlay, Input, Job, Layer, Plan, RedactOverlay, RippleOverlay, TextOverlay };
