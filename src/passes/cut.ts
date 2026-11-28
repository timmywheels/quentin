/**
 * The cut: where the film gets its pacing. It turns the timeline and script into the
 * composition's timing: which footage plays and how fast (`#passes/cut-footage`), and when
 * each line is said, with the picture held to make room for it (`#passes/cut-lines`). The
 * cursor and overlays start empty, for the passes after it.
 */
import type { AssetRef, Rect, Timeline } from "#formats/timeline";
import type { Brand, Build, Pass } from "#contracts/plugins";
import type { Canvas, Composition, SourceHash, TextStyle } from "#formats/composition";
import { endOf, keptActions, playClips, withHolds } from "#passes/cut-footage";
import { COMPOSITION_VERSION } from "#formats/composition";
import type { Script } from "#formats/script";
import { fit as fitFrame } from "#core/geometry";
import { hashJson } from "#core/hash";
import { placeScript } from "#passes/cut-lines";
import { readyAt } from "#formats/events";

interface CutOptions {
  /** Where the footage sits in its frame when it is shorter than it: centred (default) or at the top. */
  align?: "centre" | "top";
  canvas: Canvas;
  /** The space the footage is fitted into, keeping its shape; default: the canvas. */
  frame?: Rect;
  /** Must include "caption". */
  styles: Record<string, TextStyle>;
  /** Speed-up for long typing; default 2. */
  typingRate?: number;
}

/** Twice as fast: typed text still reads as typing, and a long form fills in half the time. */
const TYPING_RATE = 2,
  CAPTION_STYLE = "caption",
  NO_FONTS = 0,
  CANVAS_ORIGIN = 0,
  NO_SPEED = 0,
  VERSION = 3,
  /**
   * The footage to cut, refusing a timeline recorded without it.
   * @param {Timeline} timeline - The timeline.
   * @returns {AssetRef} The footage.
   */
  footageOf = (timeline: Timeline): AssetRef => {
    if (!timeline.footage) {
      throw new Error(`Timeline "${timeline.id}" has no footage to cut. Replay it to film the footage again.`);
    }
    return timeline.footage;
  },
  /**
   * Where the footage sits: as large as fits in the frame asked for (or the canvas), keeping
   * the viewport's shape so a recording is never stretched; centred, or at the frame's top.
   * @param {Timeline} timeline - The timeline, for the viewport's shape.
   * @param {CutOptions} options - The canvas and, maybe, a frame and an alignment.
   * @returns {Rect} The footage's rect, in canvas pixels.
   */
  frameOf = (timeline: Timeline, options: CutOptions): Rect => {
    const box = options.frame ?? { height: options.canvas.height, left: CANVAS_ORIGIN, top: CANVAS_ORIGIN, width: options.canvas.width },
      fitted = fitFrame(timeline.surface.viewport, box);
    if (options.align === "top") {
      return { ...fitted, top: box.top };
    }
    return fitted;
  },
  /**
   * The brand's font files, for styles that name them.
   * @param {Brand} brand - The build's brand.
   * @returns {Pick<Composition, "fonts">} The fonts, or nothing when the brand has none.
   */
  fontsOf = (brand: Brand): Pick<Composition, "fonts"> => {
    if (!brand.fonts || brand.fonts.length === NO_FONTS) {
      return {};
    }
    return { fonts: brand.fonts };
  },
  /**
   * What the composition was compiled from, by the hash of each one's content.
   * @param {Timeline} timeline - The timeline.
   * @param {Script | undefined} script - The script, when the build has one.
   * @returns {Composition["source"]} The hashes, under the project's file names.
   */
  sourceOf = (timeline: Timeline, script: Script | undefined): Composition["source"] => {
    const timelineRef: SourceHash = { path: "timeline.json", sha256: hashJson(timeline) };
    if (!script) {
      return { timeline: timelineRef };
    }
    return { script: { path: "script.json", sha256: hashJson(script) }, timeline: timelineRef };
  },
  /**
   * Cuts the footage, places the script on it and builds the composition.
   * @param {Build} build - The timeline and, usually, the script.
   * @param {CutOptions} options - The canvas, frame, styles and typing rate.
   * @param {Brand} brand - The brand, for its fonts.
   * @returns {Composition} The composition, passing `checkComposition`.
   */
  compose = (build: Build, options: CutOptions, brand: Brand): Composition => {
    const { script, timeline } = build,
      asset = footageOf(timeline),
      actions = keptActions(timeline),
      plays = playClips(actions, options.typingRate ?? TYPING_RATE, { from: readyAt(timeline), to: timeline.end }),
      { audio, captions, chapters, holds } = placeScript(script, timeline, { end: endOf(plays), kept: actions, plays }),
      video = withHolds(plays, holds);
    return {
      audio,
      canvas: options.canvas,
      captions,
      chapters,
      cursor: [],
      duration: endOf(video),
      ...fontsOf(brand),
      footage: { asset, rect: frameOf(timeline, options) },
      overlays: [],
      source: sourceOf(timeline, script),
      styles: options.styles,
      version: COMPOSITION_VERSION,
      video,
    };
  },
  /**
   * The cut pass: the timeline and script in, the composition's timing out.
   * @param {CutOptions} options - The canvas, where the footage sits, the text styles and the typing rate.
   * @returns {Pass} The pass.
   */
  cut = (options: CutOptions): Pass => {
    if (!(CAPTION_STYLE in options.styles)) {
      throw new Error(`The cut needs a "${CAPTION_STYLE}" style for the script's lines; it was given: ${Object.keys(options.styles).join(", ")}.`);
    }
    if ((options.typingRate ?? TYPING_RATE) <= NO_SPEED) {
      throw new Error(`The typing rate must be above 0; it is ${String(options.typingRate)}.`);
    }
    return {
      name: "cut",
      // Async, so a timeline the cut can't use rejects the build rather than throwing past it.
      run: async (build, context) => ({ ...build, composition: await Promise.resolve(compose(build, options, context.brand)) }),
      settings: options,
      uses: ["brand.fonts"],
      version: VERSION,
    };
  };

export { cut };
export type { CutOptions };
