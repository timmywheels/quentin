/**
 * The Composition: the finished film described as data, before any pixels. Passes build
 * it up; renderers turn it into files. Because every renderer reads the same description,
 * ffmpeg, Remotion or a cloud service are interchangeable, and one composition can be
 * rendered as several outputs.
 *
 * Two clocks appear here, always named: `at` is the film's output clock; `from`, `to` and
 * `hold` are the footage's source clock (the timeline's). Positions are canvas pixels.
 */
import type { AssetRef, Ms, Rect } from "#formats/timeline";

const COMPOSITION_VERSION = 1;

/** A stretch of the footage. `rate` 1 is real time; 2 plays twice as fast (long typing). */
interface PlayClip {
  at: Ms;
  from: Ms;
  rate?: number;
  to: Ms;
}

/** One frame of the footage, held while a line finishes. */
interface HoldClip {
  at: Ms;
  duration: Ms;
  hold: Ms;
}

type Clip = HoldClip | PlayClip;

/** Where the cursor is at a moment; the renderer eases between keys. */
interface CursorKey {
  at: Ms;
  down?: boolean;
  left: number;
  top: number;
}

interface Caption {
  at: Ms;
  duration: Ms;
  /** A key of the composition's styles. */
  style: string;
  text: string;
}

interface AudioClip {
  asset: AssetRef;
  at: Ms;
  gain?: number;
  kind: "effect" | "music" | "voice";
}

/**
 * One of the files a composition was compiled from: its name in the project and `hashJson` of
 * its parsed value. Not an AssetRef: the hash is of the value, not of the file's bytes.
 */
interface SourceHash {
  path: string;
  sha256: string;
}

/** How an image or text fades: in over `in` from its start, out over `out` to its end. Left out, it cuts. */
interface Fade {
  in?: Ms;
  out?: Ms;
}

/** Something drawn over the film for a while. */
type Overlay = { at: Ms; duration: Ms } & (
  /**
   * A picture. Left on the stage ("chrome", the default) it stays put while the camera zooms; on
   * the footage layer it sits under the cursor and zooms and pans with the footage, so a badge
   * or callout stays on its control. A footage image belongs inside footage.rect.
   */
  | { asset: AssetRef; fade?: Fade; kind: "image"; layer?: "chrome" | "footage"; rect: Rect }
  /**
   * The part of the footage frame the viewer sees, in canvas pixels inside footage.rect: a
   * zoom when smaller than the frame. The footage and what marks it (cursor, highlights,
   * ripples, redactions, footage images) zoom to fill the frame; the canvas, captions, text and
   * the other images stay put.
   */
  | { kind: "camera"; rect: Rect }
  | { kind: "highlight"; rect: Rect }
  /** A ring that spreads from a click and fades: `rect` is the ring at its widest, centred on the click. */
  | { kind: "ripple"; rect: Rect }
  /** Blurred out: personal data the footage shows. */
  | { kind: "redact"; rect: Rect }
  | { fade?: Fade; kind: "text"; rect: Rect; style: string; text: string }
);

interface TextStyle {
  /** Where text in a rect sits across it: from its left (the default), centred, or against its right. Captions always centre. */
  align?: "center" | "left" | "right";
  background?: string;
  /** Where text in this style sits, in canvas pixels. */
  box?: Rect;
  color: string;
  font: string;
  size: number;
}

interface Chapter {
  at: Ms;
  title: string;
}

interface Canvas {
  background?: string;
  fps: number;
  height: number;
  width: number;
}

/** Where the footage sits on the canvas: the whole canvas, or a phone screen on a stage. */
interface FootagePlacement {
  asset: AssetRef;
  /** A grayscale image the size of `rect`: white shows the footage, black hides it. */
  mask?: AssetRef;
  rect: Rect;
}

interface Composition {
  audio: AudioClip[];
  /**
   * An image the canvas's size, drawn over the canvas's background and under the footage: a
   * window's frame and shadow around it. Nothing over the footage belongs here.
   */
  backdrop?: AssetRef;
  canvas: Canvas;
  captions: Caption[];
  chapters: Chapter[];
  cursor: CursorKey[];
  duration: Ms;
  /** Font files the styles may name beyond the fonts the machine has: the brand's. */
  fonts?: AssetRef[];
  footage: FootagePlacement;
  overlays: Overlay[];
  /** What it was compiled from, by content hash, so a stale composition is caught. */
  source: { script?: SourceHash; timeline: SourceHash };
  styles: Record<string, TextStyle>;
  version: typeof COMPOSITION_VERSION;
  /** Back to back on the output clock, covering the duration exactly. */
  video: Clip[];
}

export { COMPOSITION_VERSION };
export type {
  AudioClip,
  Canvas,
  Caption,
  Chapter,
  Clip,
  Composition,
  CursorKey,
  Fade,
  FootagePlacement,
  HoldClip,
  Overlay,
  PlayClip,
  SourceHash,
  TextStyle,
};
