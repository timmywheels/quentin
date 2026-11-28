/**
 * The overlays drawn on the canvas, each a layer of the filter graph: redactions, images and
 * subtitles (highlights are `#renderers/highlights`). A layer is told the label it reads and
 * the label it writes; labels it needs inside are its output label plus a letter, so they
 * never clash.
 */
import type { Composition, Overlay } from "#formats/composition";
import type { ImageOverlay, Layer, Plan, RedactOverlay } from "#renderers/types";
import { seconds, within } from "#renderers/ease";
import type { Rect } from "#formats/timeline";
import { WORK } from "#renderers/work";
import path from "node:path";

const MS_PER_SECOND = 1000,
  NONE = 0,
  ONE = 1,
  /** Redactions shrink the area this much and scale it back up: a blur no text survives. */
  REDACT_SHRINK = 16,
  /**
   * The fades an image or text asks for, as ffmpeg's alpha fades on the film's clock.
   * @param {ImageOverlay} overlay - The overlay.
   * @returns {string} The filters, each led by a comma; empty when it cuts in and out.
   */
  fadeFilters = (overlay: ImageOverlay): string => {
    const fadeIn = overlay.fade?.in ?? NONE,
      fadeOut = overlay.fade?.out ?? NONE,
      fades: string[] = [];
    if (fadeIn > NONE) {
      fades.push(`,fade=t=in:st=${seconds(overlay.at)}:d=${seconds(fadeIn)}:alpha=1`);
    }
    if (fadeOut > NONE) {
      fades.push(`,fade=t=out:st=${seconds(overlay.at + overlay.duration - fadeOut)}:d=${seconds(fadeOut)}:alpha=1`);
    }
    return fades.join("");
  },
  /**
   * Escapes a file path for a filter option inside a filter graph: once for the option
   * parser (\ ' :) and again for the graph parser (\ ' [ ] , ;), which unescapes first.
   * @param {string} file - A path.
   * @returns {string} The path as a filter option value.
   */
  filterPath = (file: string): string => file.replaceAll(/[\\':]/gu, String.raw`\$&`).replaceAll(/[\\'[\],;]/gu, String.raw`\$&`),
  /**
   * A rect cut down to the part inside the canvas, in whole pixels.
   * @param {Rect} rect - Any rect, in canvas pixels.
   * @param {Composition} composition - The composition, for its canvas.
   * @returns {Rect | null} The visible part, or null when none of it is on the canvas.
   */
  onCanvas = (rect: Rect, composition: Composition): Rect | null => {
    const left = Math.max(NONE, Math.round(rect.left)),
      top = Math.max(NONE, Math.round(rect.top)),
      right = Math.min(composition.canvas.width, Math.round(rect.left + rect.width)),
      bottom = Math.min(composition.canvas.height, Math.round(rect.top + rect.height));
    if (right <= left || bottom <= top) {
      return null;
    }
    return { height: bottom - top, left, top, width: right - left };
  },
  /**
   * When an overlay shows, for a filter's `enable` option.
   * @param {Overlay} overlay - The overlay.
   * @returns {string} The expression over `t`.
   */
  showing = (overlay: Overlay): string => within([overlay], "t"),
  /**
   * A blur of one rect: shrunk to a few pixels and stretched back, laid over itself while the
   * overlay lasts.
   * @param {Rect} rect - The rect, inside the canvas.
   * @param {RedactOverlay} overlay - The redaction, for its times.
   * @returns {Layer} The layer.
   */
  blur = (rect: Rect, overlay: RedactOverlay): Layer => {
    const at = `${String(rect.left)}:${String(rect.top)}`,
      size = `${String(rect.width)}:${String(rect.height)}`,
      small = `${String(Math.max(ONE, Math.round(rect.width / REDACT_SHRINK)))}:${String(Math.max(ONE, Math.round(rect.height / REDACT_SHRINK)))}`;
    return (input, output) =>
      `[${input}]split[${output}k][${output}c];[${output}c]crop=${size}:${at},scale=${small}:flags=area,scale=${size}:flags=bicubic[${output}p];[${output}k][${output}p]overlay=${at}:format=yuv444:enable='${showing(overlay)}'[${output}]`;
  },
  /**
   * An image laid on the canvas, scaled to its rect with lanczos so a logo stays crisp. A
   * fading image is looped for as long as it shows, so its alpha can change frame by frame;
   * any other is one frame shown while it lasts. A rect under a pixel either way draws
   * nothing: scale reads a 0 (or a negative) size as "keep the image's own".
   * @param {ImageOverlay} overlay - The image overlay.
   * @param {number} image - The image's input index.
   * @param {number} fps - The film's frame rate.
   * @returns {Layer[]} The layer, or none when the rect rounds to no pixels.
   */
  picture = (overlay: ImageOverlay, image: number, fps: number): Layer[] => {
    const { rect } = overlay,
      width = Math.round(rect.width),
      height = Math.round(rect.height),
      at = `x=${String(Math.round(rect.left))}:y=${String(Math.round(rect.top))}`,
      scaled = `[${String(image)}:v]scale=${String(width)}:${String(height)}:flags=lanczos,format=rgba`,
      fades = fadeFilters(overlay);
    if (width < ONE || height < ONE) {
      return [];
    }
    if (fades) {
      const frames = Math.ceil((overlay.duration * fps) / MS_PER_SECOND);
      return [(input, output) => `${scaled},loop=loop=${String(frames)}:size=1,setpts=N/(${String(fps)}*TB)+${seconds(overlay.at)}/TB${fades}[${output}i];[${input}][${output}i]overlay=${at}:eof_action=pass:format=yuv444[${output}]`];
    }
    return [(input, output) => `${scaled}[${output}i];[${input}][${output}i]overlay=${at}:format=yuv444:enable='${showing(overlay)}'[${output}]`];
  },
  /**
   * A redaction, blurring the part of its rect that is on the canvas.
   * @param {RedactOverlay} overlay - The redaction.
   * @param {Composition} composition - The composition, for its canvas.
   * @returns {Layer[]} The layer, or none when the rect is off the canvas.
   */
  redaction = (overlay: RedactOverlay, composition: Composition): Layer[] => {
    const rect = onCanvas(overlay.rect, composition);
    if (!rect) {
      return [];
    }
    return [blur(rect, overlay)];
  },
  /**
   * Subtitles from a work file drawn over the picture, with the composition's fonts available
   * beside the system's when it brings some.
   * @param {Plan} plan - The render, for its scratch folder and fonts.
   * @param {string} file - The work file's name.
   * @returns {Layer} The layer.
   */
  subtitles = (plan: Plan, file: string): Layer => {
    let fonts = "";
    if ((plan.composition.fonts ?? []).length > NONE) {
      fonts = `:fontsdir=${filterPath(path.join(plan.work, WORK.fonts))}`;
    }
    return (input, output) => `[${input}]ass=filename=${filterPath(path.join(plan.work, file))}${fonts}[${output}]`;
  };

export { filterPath, onCanvas, picture, redaction, subtitles };
