/**
 * What every look pass shares: the composition the cut pass made, and the two conversions (footage time to film time, viewport to canvas) that place
 * a drawing where and when something happened.
 */
import type { Build, Pass } from "#contracts/plugins";
import type { Composition, Overlay } from "#formats/composition";
import type { Ms, Point, Rect } from "#formats/timeline";
import { placement, toCanvasPoint, toCanvasRect } from "#core/geometry";
import { nearestOutputTime } from "#core/clock";

/** A composition with what a look pass needs to place things on it. */
interface Film {
  composition: Composition;
  /**
   * Where a viewport point is on the canvas.
   * @param {Point} point - In the surface's viewport pixels.
   * @returns {Point} In canvas pixels.
   */
  point: (point: Point) => Point;
  /**
   * Where a viewport box is on the canvas.
   * @param {Rect} rect - In the surface's viewport pixels.
   * @returns {Rect} In canvas pixels.
   */
  rect: (rect: Rect) => Rect;
  /**
   * When the film shows a moment of the footage.
   * @param {Ms} source - A time on the timeline's clock.
   * @returns {Ms} The time on the film's clock.
   */
  time: (source: Ms) => Ms;
}

/**
 * The composition the cut pass made.
 * @param {Build} build - The build so far.
 * @returns {Composition} Its composition.
 */
const composed = (build: Build): Composition => {
    if (!build.composition) {
      throw new Error("Run the cut pass first.");
    }
    return build.composition;
  },
  /**
   * A pass that only draws: it reads the build and returns it changed, waiting on nothing.
   * @param {Omit<Pass, "run">} about - The pass's name, its options as settings, and its version.
   * @param {(build: Build) => Build} draw - What it does to the build.
   * @returns {Pass} The pass.
   */
  drawing = (about: Omit<Pass, "run">, draw: (build: Build) => Build): Pass => ({
    ...about,
    // oxlint-disable-next-line eslint/require-await, typescript/require-await -- Pass.run is async for passes that wait on a model or the store; drawing waits on nothing.
    run: async (build) => draw(build),
  }),
  /**
   * The film a look pass draws on.
   * @param {Build} build - The build so far.
   * @returns {Film} Its composition, with times and positions mapped onto it.
   */
  film = (build: Build): Film => {
    const composition = composed(build),
      place = placement(build.timeline.surface.viewport, composition.footage.rect);
    return {
      composition,
      point: (point) => toCanvasPoint(point, place),
      rect: (rect) => toCanvasRect(rect, place),
      time: (source) => Math.round(nearestOutputTime(composition.video, source)),
    };
  },
  /**
   * The build with overlays added to its composition.
   * @param {Build} build - The build so far.
   * @param {Composition} composition - Its composition.
   * @param {Overlay[]} overlays - What to draw.
   * @returns {Build} The build, with the overlays after the ones it had.
   */
  withOverlays = (build: Build, composition: Composition, overlays: readonly Overlay[]): Build => ({
    ...build,
    composition: { ...composition, overlays: [...composition.overlays, ...overlays] },
  });

export { drawing, film, withOverlays };
export type { Film };
