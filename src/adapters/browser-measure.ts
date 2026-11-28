/**
 * Measuring a target on screen: where its box is and where the mouse should go. A box is in
 * the page's viewport pixels whichever frame the element is in, which is where the film's
 * overlays are drawn.
 */
import type { Point, Rect } from "#formats/timeline";
import type { Located } from "#adapters/browser-frames";
import type { Locator } from "playwright";
import { centre } from "#core/geometry";
import { reveal } from "#adapters/browser-frames";
import { rounded } from "#adapters/browser-snapshot";

/** A box as Playwright measures it. */
type Box = NonNullable<Awaited<ReturnType<Locator["boundingBox"]>>>;

/** An element found and measured. */
interface Measured {
  locator: Locator;
  pointer: Point;
  rect: Rect;
}

/* An action that can't happen fails in seconds, so the run records it and goes on
   instead of hanging for Playwright's 30 second default. */
const ACT_TIMEOUT_MS = 5000,
  /**
   * The error to record when an element can't be brought into view. Waiting out the timeout
   * means it never showed up, which the timeline says plainly; anything else is passed on.
   * @param {unknown} error - What Playwright threw.
   * @param {string} label - How the error names the element.
   * @returns {unknown} The error to throw.
   */
  missing = (error: unknown, label: string): unknown => {
    if (error instanceof Error && error.name === "TimeoutError") {
      return new Error(`${label} is not on screen.`, { cause: error });
    }
    return error;
  },
  /**
   * Where an element is: its box and middle, in whole viewport pixels.
   * @param {Box | null} box - From Playwright; null when the element has no box.
   * @param {string} label - How the error names the element.
   * @returns {{ pointer: Point; rect: Rect }} Its box and middle.
   */
  placed = (box: Box | null, label: string): { pointer: Point; rect: Rect } => {
    if (!box) {
      throw new Error(`${label} is not on screen.`);
    }
    const rect = rounded(box),
      middle = centre(rect);
    return { pointer: { left: Math.round(middle.left), top: Math.round(middle.top) }, rect };
  },
  /**
   * Brings an element into view (and the frames holding it) and finds its box and middle.
   * @param {Located | null} located - The element and its frame; null when it was never found.
   * @param {string} label - How errors name it.
   * @returns {Promise<Measured>} The element, its box and its middle, in viewport pixels of the page.
   */
  measure = async (located: Located | null, label: string): Promise<Measured> => {
    if (!located) {
      throw new Error(`${label} is not on screen.`);
    }
    const { frame, locator } = located;
    try {
      await reveal(frame, ACT_TIMEOUT_MS);
      await locator.scrollIntoViewIfNeeded({ timeout: ACT_TIMEOUT_MS });
    } catch (error) {
      throw missing(error, label);
    }
    return { locator, ...placed(await locator.boundingBox({ timeout: ACT_TIMEOUT_MS }), label) };
  };

export { ACT_TIMEOUT_MS, measure };
