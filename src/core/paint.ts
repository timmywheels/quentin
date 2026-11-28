/**
 * Drawing with nothing but arithmetic, for the masks, window frames and outlines Quentin
 * stores as PNGs. A shape is a signed distance (negative inside), so its edge is
 * antialiased at any size, and colours are laid over one another the way a browser would.
 */
import type { Rect, Size } from "#formats/timeline";
import type { Rgba } from "#core/colour";

/** Which corners of a box are rounded: all four, or only the pair along one side. */
type Corners = "all" | "bottom" | "top";

/** A box with rounded corners, in pixels. */
interface RoundedBox {
  corners: Corners;
  radius: number;
  rect: Rect;
}

const CLEAR: Rgba = { alpha: 0, blue: 0, green: 0, red: 0 },
  HALF = 2,
  NONE = 0,
  OPAQUE = 255,
  PIXEL_MIDDLE = 0.5,
  RGBA = 4,
  WHOLE = 1,
  /**
   * A number kept between two others.
   * @param {number} value - The number.
   * @param {number} low - The least it may be.
   * @param {number} high - The most it may be.
   * @returns {number} The number, clamped.
   */
  clamp = (value: number, low: number, high: number): number => Math.min(Math.max(value, low), high),
  /**
   * How much of a pixel a shape covers, from the distance of the pixel's middle to its edge.
   * @param {number} distance - From `distanceTo`.
   * @returns {number} 0 (outside) to 1 (inside).
   */
  coverage = (distance: number): number => clamp(PIXEL_MIDDLE - distance, NONE, WHOLE),
  /**
   * A colour part of the way to another.
   * @param {Rgba} from - At 0.
   * @param {Rgba} to - At 1.
   * @param {number} share - How far along, 0 to 1.
   * @returns {Rgba} The mix.
   */
  mix = (from: Rgba, to: Rgba, share: number): Rgba => {
    const along = (start: number, end: number): number => start + (end - start) * share;
    return { alpha: along(from.alpha, to.alpha), blue: along(from.blue, to.blue), green: along(from.green, to.green), red: along(from.red, to.red) };
  },
  /**
   * One colour laid over another, the top one weighted by how much of the pixel it covers.
   * @param {Rgba} under - What is there already.
   * @param {Rgba} colour - What is laid on top.
   * @param {number} amount - How much of the pixel it covers, 0 to 1.
   * @returns {Rgba} The result.
   */
  over = (under: Rgba, colour: Rgba, amount: number): Rgba => {
    const top = (colour.alpha / OPAQUE) * clamp(amount, NONE, WHOLE),
      below = (under.alpha / OPAQUE) * (WHOLE - top),
      alpha = top + below,
      channel = (upper: number, lower: number): number => (upper * top + lower * below) / alpha;
    if (alpha <= NONE) {
      return CLEAR;
    }
    return { alpha: alpha * OPAQUE, blue: channel(colour.blue, under.blue), green: channel(colour.green, under.green), red: channel(colour.red, under.red) };
  },
  /**
   * The corner radius that applies at a height in a box: the box's radius on its rounded side.
   * @param {RoundedBox} box - The box.
   * @param {number} top - The height, in pixels.
   * @returns {number} The radius there.
   */
  radiusAt = (box: RoundedBox, top: number): number => {
    const upper = top < box.rect.top + box.rect.height / HALF;
    if (box.corners === "all" || (box.corners === "top") === upper) {
      return Math.min(box.radius, box.rect.width / HALF, box.rect.height / HALF);
    }
    return NONE;
  },
  /**
   * How far a point is from a rounded box's edge: negative inside, positive outside.
   * @param {RoundedBox} box - The box.
   * @param {number} left - The point's left, in pixels (a pixel's middle is its column plus a half).
   * @param {number} top - The point's top.
   * @returns {number} The signed distance, in pixels.
   */
  distanceTo = (box: RoundedBox, left: number, top: number): number => {
    const radius = radiusAt(box, top),
      across = Math.abs(left - box.rect.left - box.rect.width / HALF) - box.rect.width / HALF + radius,
      down = Math.abs(top - box.rect.top - box.rect.height / HALF) - box.rect.height / HALF + radius;
    return Math.hypot(Math.max(across, NONE), Math.max(down, NONE)) + Math.min(Math.max(across, down), NONE) - radius;
  },
  /**
   * The whole numbers from zero up to a count.
   * @param {number} count - How many.
   * @returns {number[]} 0, 1, ... count - 1.
   */
  range = (count: number): number[] => Array.from({ length: count }, (_unused, index) => index),
  /**
   * An image's pixels, each the colour a function gives the pixel's middle.
   * @param {Size} size - The image's size.
   * @param {(left: number, top: number) => Rgba} shade - The colour at a point.
   * @returns {Uint8Array} Red, green, blue and alpha, row by row.
   */
  paint = (size: Size, shade: (left: number, top: number) => Rgba): Uint8Array => {
    const pixels = new Uint8Array(size.width * size.height * RGBA),
      columns = range(size.width);
    for (const top of range(size.height)) {
      for (const left of columns) {
        const colour = shade(left + PIXEL_MIDDLE, top + PIXEL_MIDDLE);
        pixels.set([Math.round(colour.red), Math.round(colour.green), Math.round(colour.blue), Math.round(colour.alpha)], (top * size.width + left) * RGBA);
      }
    }
    return pixels;
  },
  /**
   * A grey mask the size of a box: white inside its rounded corners, black outside.
   * @param {Size} size - The mask's size.
   * @param {Omit<RoundedBox, "rect">} shape - Its radius and which corners are rounded.
   * @returns {Uint8Array} One byte a pixel, row by row.
   */
  roundedMask = (size: Size, shape: Omit<RoundedBox, "rect">): Uint8Array => {
    const box: RoundedBox = { ...shape, rect: { ...size, left: NONE, top: NONE } },
      /**
       * How much of one pixel the box covers.
       * @param {number} index - The pixel, counted row by row.
       * @returns {number} 0 (hidden) to 255 (shown).
       */
      shown = (index: number): number => {
        const distance = distanceTo(box, (index % size.width) + PIXEL_MIDDLE, Math.floor(index / size.width) + PIXEL_MIDDLE);
        return Math.round(OPAQUE * coverage(distance));
      };
    return Uint8Array.from(range(size.width * size.height), (index) => shown(index));
  };

export { CLEAR, coverage, distanceTo, mix, over, paint, roundedMask };
export type { Corners, RoundedBox };
