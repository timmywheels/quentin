/*
 * What a third-party pass, renderer or middleware builds with: the one rule for which actions
 * a film shows, the only conversions between the timeline's, the footage's and the film's
 * clocks and between viewport and canvas pixels, how an action is put in words, and what a
 * look pass needs to place a drawing and make an image of it, where a renderer stores its
 * output, the files a sink publishes beside one, and what a voice needs to measure and store
 * its clips. The built-in passes and voices use these same functions, so a plugin agrees with them.
 */

export { actionsOf, isAction, isShown, shownActions } from "#formats/events";
export { firstShownFrom, nearestOutputTime, outputTime, sourceTime } from "#core/clock";
export { centre, fit, placement, toCanvasPoint, toCanvasRect } from "#core/geometry";
export type { Placement } from "#core/geometry";
export { describeAction } from "#core/actions";
export { drawing, film, withOverlays } from "#passes/look";
export type { Film } from "#passes/look";
export { encodePng } from "#core/png";
export type { Pixels } from "#core/png";
export { parseColour } from "#core/colour";
export type { Rgba } from "#core/colour";
export { renderName } from "#core/project";
export { companionsOf } from "#core/companions";
export type { Companion } from "#core/companions";
export { audioMs, checkLines, eachLineOnce } from "#adapters/audio";
