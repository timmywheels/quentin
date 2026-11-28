/**
 * Ripples as the film draws them: a thin ring, half opaque, that spreads from the click
 * point to its full size with an ease-out while it fades away. The ring is one small PNG (a
 * work file), looped for as long as the ripple shows and scaled frame by frame, so its line
 * thins as it spreads, like a ripple's.
 */
import { CLEAR, coverage, over, paint } from "#core/paint";
import type { Layer, RippleOverlay } from "#renderers/types";
import { seconds, term } from "#renderers/ease";
import type { Composition } from "#formats/composition";
import { encodePng } from "#core/png";
import { parseColour } from "#core/colour";

/** A pixel's room for the ring's soft outer edge. */
const EDGE = 1,
  HALF = 2,
  /** Line width as a share of the canvas's height at full size: 3 pixels at 1080p. */
  LINE_SHARE = 0.0028,
  MIN_LINE = 2,
  /** The smallest the ring is drawn, so ffmpeg never scales it to nothing. */
  MIN_SIZE = 2,
  MS_PER_SECOND = 1000,
  /** A pixel's middle, from its top left corner. */
  PIXEL_MIDDLE = 0.5,
  /** A dark neutral: at half strength it reads on white and on the brand's colours without shouting. */
  RIPPLE_COLOUR = "#141414",
  /** Ripples use the "ripple" style's colour when the composition defines one. */
  RIPPLE_STYLE = "ripple",
  /** It starts at this share of its size and this opacity. */
  START = { opacity: 0.5, size: 0.15 },
  WHOLE = 1,
  /**
   * A ripple's ring at its full size: a line around the inside of its rect, clear elsewhere.
   * @param {RippleOverlay} overlay - The ripple.
   * @param {Composition} composition - The composition, for its canvas and styles.
   * @returns {Promise<Uint8Array>} The PNG.
   */
  drawRipple = async (overlay: RippleOverlay, composition: Composition): Promise<Uint8Array> => {
    const size = { height: Math.round(overlay.rect.height), width: Math.round(overlay.rect.width) },
      line = Math.max(MIN_LINE, Math.round(composition.canvas.height * LINE_SHARE)),
      colour = parseColour(composition.styles[RIPPLE_STYLE]?.color ?? RIPPLE_COLOUR),
      middle = { left: size.width / HALF, top: size.height / HALF },
      radius = Math.min(size.width, size.height) / HALF - line / HALF - EDGE,
      pixels = paint(size, (left, top) => {
        const away = Math.hypot(left + PIXEL_MIDDLE - middle.left, top + PIXEL_MIDDLE - middle.top);
        return over(CLEAR, colour, coverage(Math.abs(away - radius) - line / HALF));
      }),
      png = await encodePng({ format: "rgba", height: size.height, pixels, width: size.width });
    return png;
  },
  /**
   * A ripple's ring, looped for as long as it shows, spreading with an ease-out from a small
   * share of its size while it fades from half strength to nothing, centred on the click.
   * @param {RippleOverlay} overlay - The ripple.
   * @param {number} input - Its ring's input index.
   * @param {Composition} composition - The composition, for its frame rate.
   * @returns {Layer} The layer.
   */
  rippleLayer = (overlay: RippleOverlay, input: number, composition: Composition): Layer => {
    const { fps } = composition.canvas,
      { rect } = overlay,
      frames = Math.ceil((overlay.duration * fps) / MS_PER_SECOND),
      progress = `clip((t-${seconds(overlay.at)})/${seconds(overlay.duration)},0,1)`,
      size = `(${term(START.size)}+${term(WHOLE - START.size)}*(1-pow(1-${progress},3)))`,
      timing = `loop=loop=${String(frames)}:size=1,setpts=N/(${String(fps)}*TB)+${seconds(overlay.at)}/TB`,
      fading = `colorchannelmixer=aa=${term(START.opacity)},fade=t=out:st=${seconds(overlay.at)}:d=${seconds(overlay.duration)}:alpha=1`,
      spread = `scale=w='max(${String(MIN_SIZE)},round(iw*${size}))':h='max(${String(MIN_SIZE)},round(ih*${size}))':eval=frame`;
    return (below, output) =>
      `[${String(input)}:v]format=rgba,${timing},${fading},${spread}[${output}r];[${below}][${output}r]overlay=x='${term(rect.left + rect.width / HALF)}-overlay_w/2':y='${term(rect.top + rect.height / HALF)}-overlay_h/2':eof_action=pass:format=yuv444[${output}]`;
  };

export { drawRipple, rippleLayer };
