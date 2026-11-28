/**
 * The cursor the film draws, since surfaces record none: a white arrow with a dark edge and a
 * soft shadow, so it reads on light and dark screens alike. It is drawn from a polygon at
 * whatever size the canvas needs (supersampled for smooth edges), so a 4K film gets a crisp
 * cursor rather than a stretched bitmap.
 */
import type { Canvas } from "#formats/composition";
import type { Point } from "#formats/timeline";
import { encodePng } from "#core/png";

/** A drawn cursor's size, and where its tip is inside the image: the point that sits on the key. */
interface Sprite {
  height: number;
  tip: Point;
  width: number;
}

/** The cursor's pixels, red, green, blue and alpha, row by row. */
interface Image {
  height: number;
  pixels: Uint8Array;
  width: number;
}

/** How opaque one spot of the cursor is, and how light (0 black, 255 white). */
interface Shade {
  alpha: number;
  grey: number;
}

const ARROW: readonly Point[] = [
    { left: 0, top: 0 },
    { left: 0, top: 17 },
    { left: 4.2, top: 13.2 },
    { left: 6.9, top: 19.4 },
    { left: 9.6, top: 18.2 },
    { left: 6.9, top: 12.2 },
    { left: 12.4, top: 12.2 },
  ],
  ARROW_WIDTH = 12.4,
  ARROW_HEIGHT = 19.4,
  /** Room around the arrow for its shadow, in arrow units. */
  MARGIN = 3,
  /** The arrow's height as a share of the canvas's shorter side: about 36 pixels at 1080p. */
  SIZE = 0.033,
  /** A pressed cursor is drawn this much smaller: the viewer sees the click land. */
  PRESSED = 0.8,
  EDGE = 1,
  SHADOW = { alpha: 0.35, left: 0.4, softness: 2, top: 1.2 },
  SAMPLES = 4,
  WHITE = 255,
  BLACK = 0,
  FULL = 1,
  CLEAR = 0,
  HALF = 0.5,
  RGBA = 4,
  PAIR = 2,
  /**
   * Adds numbers up.
   * @param {number[]} values - The numbers.
   * @returns {number} Their total.
   */
  sum = (values: readonly number[]): number => {
    let total = CLEAR;
    for (const value of values) {
      total += value;
    }
    return total;
  },
  /**
   * How far a point is from a segment.
   * @param {Point} point - The point.
   * @param {Point} from - One end.
   * @param {Point} to - The other end.
   * @returns {number} The distance.
   */
  segmentDistance = (point: Point, from: Point, to: Point): number => {
    const across = to.left - from.left,
      down = to.top - from.top,
      along = Math.max(CLEAR, Math.min(FULL, ((point.left - from.left) * across + (point.top - from.top) * down) / (across * across + down * down)));
    return Math.hypot(point.left - from.left - along * across, point.top - from.top - along * down);
  },
  /**
   * The arrow's edges, each as its two ends.
   * @returns {[Point, Point][]} One pair per edge, closing the shape.
   */
  edges = (): [Point, Point][] => ARROW.map((from, index) => [from, ARROW[(index + FULL) % ARROW.length] ?? from]),
  /**
   * How far a point is from the arrow's outline: negative inside, positive outside.
   * @param {Point} point - In arrow units, the tip at the origin.
   * @returns {number} The signed distance.
   */
  signedDistance = (point: Point): number => {
    const distance = Math.min(...edges().map(([from, to]) => segmentDistance(point, from, to))),
      crossings = edges().filter(([from, to]) => from.top > point.top !== to.top > point.top && point.left < from.left + ((point.top - from.top) * (to.left - from.left)) / (to.top - from.top));
    if (crossings.length % PAIR === FULL) {
      return -distance;
    }
    return distance;
  },
  /**
   * The cursor at one point: white inside, a dark edge, and a soft shadow below and right.
   * @param {Point} point - In arrow units, the tip at the origin.
   * @returns {Shade} What is drawn there.
   */
  shade = (point: Point): Shade => {
    const inside = signedDistance(point),
      shadow = signedDistance({ left: point.left - SHADOW.left, top: point.top - SHADOW.top });
    if (inside < -EDGE) {
      return { alpha: FULL, grey: WHITE };
    }
    if (inside <= CLEAR) {
      return { alpha: FULL, grey: BLACK };
    }
    return { alpha: SHADOW.alpha * Math.max(CLEAR, Math.min(FULL, FULL - shadow / SHADOW.softness)), grey: BLACK };
  },
  /**
   * Pixels per arrow unit for a canvas.
   * @param {Canvas} canvas - The canvas the cursor is drawn on.
   * @param {boolean} pressed - Whether the button is down.
   * @returns {number} The scale.
   */
  cursorScale = (canvas: Canvas, pressed: boolean): number => {
    const scale = (Math.min(canvas.width, canvas.height) * SIZE) / ARROW_HEIGHT;
    if (pressed) {
      return scale * PRESSED;
    }
    return scale;
  },
  /**
   * The size of the image a cursor is drawn in, and where its tip is.
   * @param {number} scale - Pixels per arrow unit, from `cursorScale`.
   * @returns {Sprite} The image's size and the tip's position in it.
   */
  cursorSprite = (scale: number): Sprite => ({
    height: Math.ceil((ARROW_HEIGHT + MARGIN + MARGIN) * scale),
    tip: { left: Math.round(MARGIN * scale), top: Math.round(MARGIN * scale) },
    width: Math.ceil((ARROW_WIDTH + MARGIN + MARGIN) * scale),
  }),
  /**
   * One pixel, averaged over a grid of samples inside it so edges come out smooth.
   * @param {number} left - The pixel's column.
   * @param {number} top - The pixel's row.
   * @param {number} scale - Pixels per arrow unit.
   * @returns {Shade} The pixel; grey is unpremultiplied.
   */
  pixel = (left: number, top: number, scale: number): Shade => {
    const offsets = Array.from({ length: SAMPLES }, (_unused, index) => (index + HALF) / SAMPLES),
      shades = offsets.flatMap((down) => offsets.map((across) => shade({ left: (left + across) / scale - MARGIN, top: (top + down) / scale - MARGIN }))),
      alpha = sum(shades.map((one) => one.alpha)),
      light = sum(shades.map((one) => one.alpha * one.grey));
    if (alpha === CLEAR) {
      return { alpha: CLEAR, grey: BLACK };
    }
    return { alpha: alpha / shades.length, grey: light / alpha };
  },
  /**
   * The cursor's pixels.
   * @param {number} scale - Pixels per arrow unit, from `cursorScale`.
   * @returns {Image} The image, sized as `cursorSprite(scale)` says.
   */
  paint = (scale: number): Image => {
    const { height, width } = cursorSprite(scale),
      pixels = new Uint8Array(width * height * RGBA);
    for (const index of Array.from({ length: width * height }, (_unused, at) => at)) {
      const { alpha, grey } = pixel(index % width, Math.floor(index / width), scale),
        value = Math.round(grey);
      pixels.set([value, value, value, Math.round(alpha * WHITE)], index * RGBA);
    }
    return { height, pixels, width };
  },
  /**
   * Draws the cursor as a PNG.
   * @param {number} scale - Pixels per arrow unit, from `cursorScale`.
   * @returns {Promise<Uint8Array>} The PNG's bytes, sized as `cursorSprite(scale)` says.
   */
  drawCursor = async (scale: number): Promise<Uint8Array> => {
    const png = await encodePng({ format: "rgba", ...paint(scale) });
    return png;
  };

export { cursorScale, cursorSprite, drawCursor };
export type { Sprite };
