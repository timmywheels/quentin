/**
 * Doing things in the browser the way a person does: the mouse glides to the middle of the
 * target, then clicks; typing replaces what the field held, a key at a time. The recording
 * shows no cursor (that is drawn at render time), but hover states come and go naturally.
 */
import { ACT_TIMEOUT_MS, measure } from "#adapters/browser-measure";
import type { Action, Point, Rect, Target } from "#formats/timeline";
import type { Locator, Page } from "playwright";
import type { Performed } from "#contracts/plugins";
import { findTarget } from "#adapters/browser-frames";
import { uploadable } from "#adapters/browser-files";
import { waitOn } from "#adapters/browser-wait";

/** The page and where its mouse is: each glide starts from here. */
interface Hand {
  page: Page;
  pointer: Point;
  /** `performance.now()` when the recording began: the clock an action's `at` is on. */
  started: number;
  /** The only folder files are uploaded from, or "" for none. */
  uploads: string;
}

/** A target found on screen, ready to act on. */
interface Reached {
  /** Absent for a target given as a point: there is no element to ask. */
  locator?: Locator;
  pointer: Point;
  rect?: Rect;
}

/* One frame at 60 fps: the glide moves the mouse once a frame, as a hand would. */
const FRAME_MS = 16,
  GLIDE_MAX_STEPS = 30,
  /* About 30 pixels a frame, and never more than half a second, so a long glide looks unhurried
     without slowing the run. */
  GLIDE_PIXELS_PER_STEP = 30,
  HALF = 2,
  NO_HORIZONTAL_SCROLL = 0,
  ONE_STEP = 1,
  /* A brisk typist: slow enough to read in the footage; the cut speeds long typing up. */
  TYPING_DELAY_MS = 70,
  /**
   * Clicks what was reached: the element when there is one, so Playwright waits until it
   * can take the click, or else the point.
   * @param {Page} page - The page.
   * @param {Reached} reached - From `reach`.
   * @returns {Promise<void>} Resolves once clicked.
   */
  clickReached = async (page: Page, reached: Reached): Promise<void> => {
    if (reached.locator) {
      await reached.locator.click({ timeout: ACT_TIMEOUT_MS });
      return;
    }
    await page.mouse.click(reached.pointer.left, reached.pointer.top);
  },
  /**
   * Eases a move so it starts and ends gently.
   * @param {number} progress - From 0 to 1.
   * @returns {number} Eased progress, from 0 to 1.
   */
  ease = (progress: number): number => (ONE_STEP - Math.cos(progress * Math.PI)) / HALF,
  /**
   * Moves the mouse through points, one frame apart.
   * @param {Page} page - The page.
   * @param {Point[]} points - Where to move, in order.
   * @returns {Promise<void>} Resolves at the last point.
   */
  moveThrough = async (page: Page, points: Point[]): Promise<void> => {
    const [next, ...rest] = points;
    if (!next) {
      return;
    }
    await page.mouse.move(next.left, next.top);
    await page.waitForTimeout(FRAME_MS);
    await moveThrough(page, rest);
  },
  /**
   * Milliseconds since the recording began.
   * @param {Hand} hand - The page, with when its recording began.
   * @returns {number} The time on the timeline's clock.
   */
  now = (hand: Hand): number => Math.round(performance.now() - hand.started),
  /**
   * What a reached target reports: when it was acted on, where the pointer landed and, for an
   * element, its box.
   * @param {Reached} reached - From `reach`.
   * @param {number} at - When the mouse had arrived and the action itself began.
   * @returns {Performed} The time, pointer and rect.
   */
  performed = (reached: Reached, at: number): Performed => {
    if (reached.rect) {
      return { at, pointer: reached.pointer, rect: reached.rect };
    }
    return { at, pointer: reached.pointer };
  },
  /**
   * Presses a key, or a chord like "ControlOrMeta+A".
   * @param {Page} page - The page.
   * @param {string} key - The key, as Playwright names it.
   * @returns {Promise<Performed>} Nothing: a key press has no target.
   */
  pressKey = async (page: Page, key: string): Promise<Performed> => {
    await page.keyboard.press(key);
    return {};
  },
  /**
   * Scrolls with the mouse wheel, where the mouse is, as a person would.
   * @param {Page} page - The page.
   * @param {number} pixels - How far down; negative scrolls up.
   * @returns {Promise<Performed>} Nothing: a scroll has no target.
   */
  scroll = async (page: Page, pixels: number): Promise<Performed> => {
    await page.mouse.wheel(NO_HORIZONTAL_SCROLL, pixels);
    return {};
  },
  /**
   * The points a glide passes through, one a frame, ending on the target.
   * @param {Point} from - Where the mouse is.
   * @param {Point} to - Where it goes.
   * @returns {Point[]} The points after `from`; the last is `to`.
   */
  waypoints = (from: Point, to: Point): Point[] => {
    const distance = Math.hypot(to.left - from.left, to.top - from.top),
      steps = Math.min(GLIDE_MAX_STEPS, Math.max(ONE_STEP, Math.round(distance / GLIDE_PIXELS_PER_STEP)));
    return Array.from({ length: steps }, (_step, index) => {
      const progress = ease((index + ONE_STEP) / steps);
      return { left: from.left + (to.left - from.left) * progress, top: from.top + (to.top - from.top) * progress };
    });
  },
  /**
   * Glides the mouse to a point.
   * @param {Hand} hand - The page and its mouse; the pointer is updated.
   * @param {Point} to - Where the mouse goes.
   * @returns {Promise<void>} Resolves once it is there.
   */
  glide = async (hand: Hand, to: Point): Promise<void> => {
    await moveThrough(hand.page, waypoints(hand.pointer, to));
    hand.pointer = to;
  },
  /**
   * Finds a target, in the page or a frame of it, and glides the mouse to its middle.
   * @param {Hand} hand - The page and its mouse.
   * @param {Target} target - By role and name, or a point.
   * @returns {Promise<Reached>} The element, its box, and where the mouse landed.
   */
  reach = async (hand: Hand, target: Target): Promise<Reached> => {
    if ("point" in target) {
      await glide(hand, target.point);
      return { pointer: target.point };
    }
    const located = await findTarget(hand.page, target, ACT_TIMEOUT_MS),
      measured = await measure(located, `${target.role} "${target.name}"`);
    await glide(hand, measured.pointer);
    return measured;
  },
  /**
   * Clicks a target.
   * @param {Hand} hand - The page and its mouse.
   * @param {Target} target - What to click.
   * @returns {Promise<Performed>} Where it was.
   */
  click = async (hand: Hand, target: Target): Promise<Performed> => {
    const reached = await reach(hand, target),
      at = now(hand);
    await clickReached(hand.page, reached);
    return performed(reached, at);
  },
  /**
   * Points at a target: the mouse glides there and rests, pressing nothing. Hover states show,
   * as they would for a person showing someone where to look.
   * @param {Hand} hand - The page and its mouse.
   * @param {Target} target - What to point at.
   * @returns {Promise<Performed>} Where it was.
   */
  point = async (hand: Hand, target: Target): Promise<Performed> => {
    const reached = await reach(hand, target);
    return performed(reached, now(hand));
  },
  /**
   * Types into a field: click it, select what it holds so typing replaces it, then type.
   * @param {Hand} hand - The page and its mouse.
   * @param {Target} target - The field.
   * @param {string} text - What to type.
   * @returns {Promise<Performed>} Where the field was.
   */
  type = async (hand: Hand, target: Target, text: string): Promise<Performed> => {
    const reached = await reach(hand, target),
      at = now(hand),
      { keyboard } = hand.page;
    await clickReached(hand.page, reached);
    await keyboard.press("ControlOrMeta+A");
    await keyboard.press("Backspace");
    await keyboard.type(text, { delay: TYPING_DELAY_MS });
    return performed(reached, at);
  },
  /**
   * Picks a file through the control that opens the file chooser. The file is checked to be
   * in the uploads folder before anything is clicked.
   * @param {Hand} hand - The page, its mouse and the uploads folder.
   * @param {Target} target - The control that opens the chooser.
   * @param {string} file - The file, by its name in the uploads folder.
   * @returns {Promise<Performed>} Where the control was.
   */
  upload = async (hand: Hand, target: Target, file: string): Promise<Performed> => {
    const allowed = await uploadable(hand.uploads, file),
      reached = await reach(hand, target),
      at = now(hand),
      [chooser] = await Promise.all([
        hand.page.waitForEvent("filechooser", { timeout: ACT_TIMEOUT_MS }),
        clickReached(hand.page, reached),
      ]);
    await chooser.setFiles(allowed);
    return performed(reached, at);
  },
  /**
   * Performs one action on the page.
   * @param {Hand} hand - The page and its mouse.
   * @param {Action} action - What to do.
   * @returns {Promise<Performed>} Where it happened; empty for actions with no target.
   */
  perform = async (hand: Hand, action: Action): Promise<Performed> => {
    switch (action.kind) {
      case "click": {
        return click(hand, action.target);
      }
      case "point": {
        return point(hand, action.target);
      }
      case "type": {
        return type(hand, action.target, action.text);
      }
      case "upload": {
        return upload(hand, action.target, action.file);
      }
      case "press": {
        return pressKey(hand.page, action.key);
      }
      case "scroll": {
        return scroll(hand.page, action.pixels);
      }
      case "wait": {
        await waitOn(hand.page, action);
        return {};
      }
      default: {
        throw new Error(`The browser can't do ${JSON.stringify(action satisfies never)}.`);
      }
    }
  };

export { perform, waypoints };
export type { Hand };
