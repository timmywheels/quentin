/**
 * Highlights as the film draws them: a rounded outline just outside the control, which fades
 * in quickly, holds steady, and fades out by the moment it ends. No pulse and no grow: a
 * steady outline says "here" without pulling the eye away from the cursor. Each is a small
 * PNG (a work file) looped for as long as it shows, so ffmpeg can fade its alpha frame by
 * frame; a drawbox can't.
 */
import { CLEAR, coverage, distanceTo, over, paint } from "#core/paint";
import type { HighlightOverlay, Layer } from "#renderers/types";
import type { Composition } from "#formats/composition";
import type { Rect } from "#formats/timeline";
import type { RoundedBox } from "#core/paint";
import { encodePng } from "#core/png";
import { parseColour } from "#core/colour";
import { seconds } from "#renderers/ease";

/** Where a highlight's image sits on the canvas, and its outline inside it. */
interface Outline {
  /** The image's rect on the canvas: the outline plus a pixel's room for its soft edge. */
  image: Rect;
  line: number;
  radius: number;
}

const EDGE = 1,
  /** How long it takes to fade in and to fade out, each at most a third of the highlight. */
  FADE = { in: 200, out: 150, share: 3 },
  HALF = 2,
  HIGHLIGHT_COLOUR = "#FFC21A",
  /** Highlights use the "highlight" style's colour when the composition defines one. */
  HIGHLIGHT_STYLE = "highlight",
  /** Line width as a share of the canvas's shorter side: 4 pixels at 1080p. */
  LINE_SHARE = 0.0037,
  MIN_LINE = 2,
  MS_PER_SECOND = 1000,
  /** The corner radius as a share of the canvas's shorter side: 10 pixels at 1080p. */
  RADIUS_SHARE = 0.009,
  /**
   * How long a highlight fades in and out.
   * @param {HighlightOverlay} overlay - The highlight.
   * @returns {{ in: number; out: number }} Milliseconds each.
   */
  fadesOf = (overlay: HighlightOverlay): { in: number; out: number } => ({
    in: Math.min(FADE.in, overlay.duration / FADE.share),
    out: Math.min(FADE.out, overlay.duration / FADE.share),
  }),
  /**
   * The outline a highlight draws: a line's width outside the rect after a gap of two, so it
   * frames the control instead of covering its edge.
   * @param {Rect} rect - The highlighted rect, on the canvas.
   * @param {Composition} composition - The composition, for its canvas.
   * @returns {Outline} Its image's rect, line width and corner radius.
   */
  outlineOf = (rect: Rect, composition: Composition): Outline => {
    const shorter = Math.min(composition.canvas.width, composition.canvas.height),
      line = Math.max(MIN_LINE, Math.round(shorter * LINE_SHARE)),
      reach = line * (HALF + EDGE) + EDGE,
      image = { height: Math.round(rect.height) + reach + reach, left: Math.round(rect.left) - reach, top: Math.round(rect.top) - reach, width: Math.round(rect.width) + reach + reach };
    return { image, line, radius: Math.round(shorter * RADIUS_SHARE) + line };
  },
  /**
   * A highlight's image: the rounded outline in the highlight colour on transparent pixels.
   * @param {HighlightOverlay} overlay - The highlight.
   * @param {Composition} composition - The composition, for its canvas and styles.
   * @returns {Promise<Uint8Array>} The PNG.
   */
  drawHighlight = async (overlay: HighlightOverlay, composition: Composition): Promise<Uint8Array> => {
    const { image, line, radius } = outlineOf(overlay.rect, composition),
      colour = parseColour(composition.styles[HIGHLIGHT_STYLE]?.color ?? HIGHLIGHT_COLOUR),
      outer: RoundedBox = { corners: "all", radius, rect: { height: image.height - EDGE - EDGE, left: EDGE, top: EDGE, width: image.width - EDGE - EDGE } },
      inner: RoundedBox = { corners: "all", radius: radius - line, rect: { height: outer.rect.height - line - line, left: EDGE + line, top: EDGE + line, width: outer.rect.width - line - line } },
      pixels = paint(image, (left, top) => over(CLEAR, colour, coverage(distanceTo(outer, left, top)) - coverage(distanceTo(inner, left, top)))),
      png = await encodePng({ format: "rgba", height: image.height, pixels, width: image.width });
    return png;
  },
  /**
   * A highlight's image, looped for as long as it shows, faded in and out, laid on its rect.
   * @param {HighlightOverlay} overlay - The highlight.
   * @param {number} input - Its image's input index.
   * @param {Composition} composition - The composition, for its canvas and frame rate.
   * @returns {Layer} The layer.
   */
  highlightLayer = (overlay: HighlightOverlay, input: number, composition: Composition): Layer => {
    const { fps } = composition.canvas,
      { image } = outlineOf(overlay.rect, composition),
      fades = fadesOf(overlay),
      end = overlay.at + overlay.duration,
      frames = Math.ceil((overlay.duration * fps) / MS_PER_SECOND),
      timing = `loop=loop=${String(frames)}:size=1,setpts=N/(${String(fps)}*TB)+${seconds(overlay.at)}/TB`,
      fading = `fade=t=in:st=${seconds(overlay.at)}:d=${seconds(fades.in)}:alpha=1,fade=t=out:st=${seconds(end - fades.out)}:d=${seconds(fades.out)}:alpha=1`;
    return (below, output) =>
      `[${String(input)}:v]format=rgba,${timing},${fading}[${output}h];[${below}][${output}h]overlay=x=${String(image.left)}:y=${String(image.top)}:eof_action=pass:format=yuv444[${output}]`;
  };

export { drawHighlight, highlightLayer, outlineOf };
export type { Outline };
