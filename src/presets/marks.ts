/**
 * What marks the footage in a preset: the cursor, the camera and how clicks show. Shared so
 * every preset offers the same choices.
 */
import type { Pass } from "#contracts/plugins";
import { camera } from "#passes/camera";
import { cursor } from "#passes/cursor";
import { highlight } from "#passes/highlight";
import { ripple } from "#passes/ripple";

/** The choices. */
interface MarkOptions {
  /** How a click shows: an outline on the control as the cursor comes to it ("highlight", the default), or a ring spreading from the click ("ripple"). */
  clicks?: "highlight" | "ripple";
  /** The most the camera zooms in, default 1.6; false keeps the whole page in view. */
  zoom?: number | false;
}

/**
 * The passes that mark the footage, in order: the cursor, the camera unless zoom is off, and the clicks.
 * @param {MarkOptions} options - The choices.
 * @returns {Pass[]} The passes.
 */
const marks = (options: MarkOptions): Pass[] => {
  const passes = [cursor()];
  if (typeof options.zoom === "number") {
    passes.push(camera({ zoom: options.zoom }));
  } else if (options.zoom !== false) {
    passes.push(camera());
  }
  if (options.clicks === "ripple") {
    passes.push(ripple());
  } else {
    passes.push(highlight());
  }
  return passes;
};

export { marks };
export type { MarkOptions };
