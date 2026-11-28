/**
 * Moving between the two spaces. The timeline records positions in the surface's viewport
 * pixels; the composition draws on canvas pixels, with the footage scaled into a frame on
 * the canvas. Every pass that draws where something was on screen goes through here.
 */
import type { Point, Rect, Size } from "#formats/timeline";

/** How the viewport maps onto the canvas: scaled, then moved. */
interface Placement {
  left: number;
  scale: number;
  top: number;
}

const HALF = 2,
  /**
   * The middle of a box.
   * @param {Rect} rect - Any box.
   * @returns {Point} Its centre.
   */
  centre = (rect: Rect): Point => ({ left: rect.left + rect.width / HALF, top: rect.top + rect.height / HALF }),
  /**
   * The largest frame of the viewport's shape that fits a box, centred in it.
   * @param {Size} viewport - The surface's viewport.
   * @param {Rect} box - The space it may use, in canvas pixels.
   * @returns {Rect} The frame, in canvas pixels.
   */
  fit = (viewport: Size, box: Rect): Rect => {
    const scale = Math.min(box.width / viewport.width, box.height / viewport.height),
      width = Math.round(viewport.width * scale),
      height = Math.round(viewport.height * scale);
    return {
      height,
      left: box.left + Math.round((box.width - width) / HALF),
      top: box.top + Math.round((box.height - height) / HALF),
      width,
    };
  },
  /**
   * How a viewport lands in a frame on the canvas.
   * @param {Size} viewport - The surface's viewport.
   * @param {Rect} frame - Where the footage sits, in canvas pixels.
   * @returns {Placement} The scale and offset.
   */
  placement = (viewport: Size, frame: Rect): Placement => ({
    left: frame.left,
    scale: frame.width / viewport.width,
    top: frame.top,
  }),
  /**
   * A viewport point on the canvas.
   * @param {Point} point - In viewport pixels.
   * @param {Placement} place - From `placement`.
   * @returns {Point} In canvas pixels.
   */
  toCanvasPoint = (point: Point, place: Placement): Point => ({
    left: Math.round(place.left + point.left * place.scale),
    top: Math.round(place.top + point.top * place.scale),
  }),
  /**
   * A viewport box on the canvas.
   * @param {Rect} rect - In viewport pixels.
   * @param {Placement} place - From `placement`.
   * @returns {Rect} In canvas pixels.
   */
  toCanvasRect = (rect: Rect, place: Placement): Rect => ({
    height: Math.round(rect.height * place.scale),
    left: Math.round(place.left + rect.left * place.scale),
    top: Math.round(place.top + rect.top * place.scale),
    width: Math.round(rect.width * place.scale),
  });

export { centre, fit, placement, toCanvasPoint, toCanvasRect };
export type { Placement };
