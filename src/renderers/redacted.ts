/**
 * What the film blurs, blurred in the screenshots too. The redact pass hides personal data as
 * redact overlays on the composition; anything else made from the same run (the guide) reads
 * them back here, so no published picture shows what the film hides. A screenshot gets every
 * blur on the film just before its action starts on that screen (from the moment it starts,
 * the next screen's blurs are up too), mapped from canvas pixels back to the viewport's and
 * then to the screenshot's own (which may be at the device's pixel ratio).
 */
import type { Rect, Size, Timeline } from "#formats/timeline";
import type { Build } from "#contracts/plugins";
import type { Composition } from "#formats/composition";
import type { Pixels } from "#core/png";
import type { Placement } from "#core/geometry";
import { decodePng } from "#renderers/png-read";
import { encodePng } from "#core/png";
import { nearestOutputTime } from "#core/clock";
import { placement } from "#core/geometry";
import { shownActions } from "#formats/events";

const NONE = 0,
  ONE = 1,
  /** How long before its action a screen's blurs are picked, in film ms: the redact pass brings the next screen's in as the action starts. */
  BEFORE_MS = 1,
  RGBA = 4,
  /** Blocks this many viewport pixels square, averaged to one colour: no letter survives. */
  CELL = 16,
  /**
   * A canvas rect back in the viewport's pixels.
   * @param {Rect} rect - In canvas pixels.
   * @param {Placement} place - How the viewport lands on the canvas.
   * @returns {Rect} In viewport pixels.
   */
  toViewport = (rect: Rect, place: Placement): Rect => ({
    height: rect.height / place.scale,
    left: (rect.left - place.left) / place.scale,
    top: (rect.top - place.top) / place.scale,
    width: rect.width / place.scale,
  }),
  /**
   * The redact overlays' rects in the viewport's pixels, by the screen each covers.
   * @param {Timeline} timeline - The run.
   * @param {Composition} composition - Its composition.
   * @returns {Map<string, Rect[]>} The rects to blur, by screen id.
   */
  screensHidden = (timeline: Timeline, composition: Composition): Map<string, Rect[]> => {
    const redacts = composition.overlays.filter((overlay) => overlay.kind === "redact"),
      place = placement(timeline.surface.viewport, composition.footage.rect),
      hidden = new Map<string, Rect[]>();
    for (const action of shownActions(timeline)) {
      const at = Math.max(NONE, Math.round(nearestOutputTime(composition.video, action.start)) - BEFORE_MS),
        rects = redacts.filter((overlay) => overlay.at <= at && at <= overlay.at + overlay.duration).map((overlay) => toViewport(overlay.rect, place));
      hidden.set(action.before, [...(hidden.get(action.before) ?? []), ...rects]);
    }
    return hidden;
  },
  /**
   * What the film blurs on each screen, in the viewport's pixels.
   * @param {Build} build - The build: its timeline, and its composition when it has one.
   * @returns {Map<string, Rect[]>} The rects to blur, by screen id; none without a composition.
   */
  hiddenRects = (build: Build): Map<string, Rect[]> => {
    if (!build.composition) {
      return new Map();
    }
    return screensHidden(build.timeline, build.composition);
  },
  /**
   * A viewport rect in a screenshot's pixels, grown to whole pixels and cut to the image.
   * @param {Rect} rect - In viewport pixels.
   * @param {{ height: number; width: number }} scale - Screenshot pixels per viewport pixel, each way.
   * @param {Pixels} image - The screenshot.
   * @returns {Rect | null} The rect, or null when none of it is on the image.
   */
  onShot = (rect: Rect, scale: { height: number; width: number }, image: Pixels): Rect | null => {
    const left = Math.max(NONE, Math.floor(rect.left * scale.width)),
      top = Math.max(NONE, Math.floor(rect.top * scale.height)),
      right = Math.min(image.width, Math.ceil((rect.left + rect.width) * scale.width)),
      bottom = Math.min(image.height, Math.ceil((rect.top + rect.height) * scale.height));
    if (right <= left || bottom <= top) {
      return null;
    }
    return { height: bottom - top, left, top, width: right - left };
  },
  /**
   * Starts from `from` up to `to`, `step` apart.
   * @param {number} from - The first.
   * @param {number} to - The end, excluded.
   * @param {number} step - The gap.
   * @returns {number[]} The starts.
   */
  steps = (from: number, to: number, step: number): number[] => Array.from({ length: Math.ceil((to - from) / step) }, (_start, index) => from + index * step),
  /**
   * The byte offsets of every pixel in a block.
   * @param {Pixels} image - The image.
   * @param {Rect} block - The block, inside the image.
   * @returns {number[]} Where each of its pixels starts.
   */
  offsetsIn = (image: Pixels, block: Rect): number[] =>
    steps(block.top, block.top + block.height, ONE).flatMap((row) => steps(block.left, block.left + block.width, ONE).map((column) => (row * image.width + column) * RGBA)),
  /**
   * The sum of some numbers.
   * @param {number[]} values - The numbers.
   * @returns {number} Their sum.
   */
  total = (values: readonly number[]): number => {
    let sum = NONE;
    for (const value of values) {
      sum += value;
    }
    return sum;
  },
  /**
   * Fills a block with its average colour.
   * @param {Pixels} image - The image, changed in place.
   * @param {Rect} block - The block, inside the image.
   */
  average = (image: Pixels, block: Rect): void => {
    const offsets = offsetsIn(image, block),
      colour = steps(NONE, RGBA, ONE).map((channel) => Math.round(total(offsets.map((at) => image.pixels[at + channel] ?? NONE)) / offsets.length));
    for (const at of offsets) {
      image.pixels.set(colour, at);
    }
  },
  /**
   * Blurs a rect into blocks of one colour each.
   * @param {Pixels} image - The image, changed in place.
   * @param {Rect} rect - The rect, inside the image.
   * @param {number} cell - The blocks' side, in the image's pixels.
   */
  mosaic = (image: Pixels, rect: Rect, cell: number): void => {
    for (const top of steps(rect.top, rect.top + rect.height, cell)) {
      for (const left of steps(rect.left, rect.left + rect.width, cell)) {
        average(image, { height: Math.min(cell, rect.top + rect.height - top), left, top, width: Math.min(cell, rect.left + rect.width - left) });
      }
    }
  },
  /**
   * A screenshot with the rects the film blurs blurred: the file as it was when there are none.
   * @param {Uint8Array} bytes - The screenshot, a PNG.
   * @param {Rect[]} rects - What to blur, in viewport pixels.
   * @param {Size} viewport - The surface's viewport, which the screenshot shows.
   * @returns {Promise<Uint8Array>} The screenshot to publish.
   */
  redactedShot = async (bytes: Uint8Array, rects: readonly Rect[], viewport: Size): Promise<Uint8Array> => {
    if (rects.length === NONE) {
      return bytes;
    }
    const image = await decodePng(bytes),
      scale = { height: image.height / viewport.height, width: image.width / viewport.width },
      cell = Math.max(ONE, Math.round(CELL * scale.width));
    for (const rect of rects.flatMap((one) => onShot(one, scale, image) ?? [])) {
      mosaic(image, rect, cell);
    }
    return encodePng(image);
  };

export { hiddenRects, redactedShot };
