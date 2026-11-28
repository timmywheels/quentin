/**
 * Controls inside iframes, cross-origin ones too (a card form from a payment provider). A target
 * is looked for in the page first, then in its frames in document order, so a scenario names a
 * card field the way it names any other control. Playwright measures a frame element's box in
 * the main frame's viewport, so the rects and pointers stay in the film's own coordinates.
 */
import type { ByRole, Named } from "#adapters/browser-snapshot";
import type { Frame, Locator, Page } from "playwright";
import { matching, rounded, snapshotControls } from "#adapters/browser-snapshot";
import type { Control } from "#formats/timeline";

/** A control found on the page, with the frame that holds it. */
interface Located {
  frame: Frame;
  locator: Locator;
}

/** Which frame holds the target, and which of the matches in that frame it is. */
interface Picked {
  frame: number;
  nth: number;
}

const FIRST = 0,
  NEXT = 1,
  NONE = 0,
  /* A control seen in a snapshot a moment ago has its box at once or not at all. */
  BOX_TIMEOUT_MS = 1000,
  INDENT = "  ",
  /* A frame that is still loading shows up within a few polls. */
  POLL_MS = 100,
  /* Wherever the url carries a token, it follows these. */
  QUERY = /[?#]/u,
  /**
   * The box of the element that holds a frame, in the page's viewport.
   * @param {Frame} frame - A frame inside the page.
   * @returns {Promise<{ height: number; width: number } | null>} The box; null when the frame has no element showing.
   */
  holderBox = async (frame: Frame): Promise<{ height: number; width: number } | null> => {
    const holder = await frame.frameElement().catch(() => null),
      box = (await holder?.boundingBox().catch(() => null)) ?? null;
    await holder?.dispose().catch(() => null);
    return box;
  },
  /**
   * Whether a frame takes up room on the page. Payment providers leave many hidden frames
   * (controllers, captchas) of no size, which never hold a control a person could use.
   * @param {Frame} frame - A frame inside the page.
   * @returns {Promise<boolean>} True when its element has a box with some area.
   */
  isShowing = async (frame: Frame): Promise<boolean> => {
    const box = await holderBox(frame);
    if (!box) {
      return false;
    }
    return box.width > NONE && box.height > NONE;
  },
  /**
   * A frame and the frames inside it that show, the frame first and then each inner frame
   * followed by its own inner frames: the order they come in the page. A frame that isn't
   * showing hides everything inside it. Read afresh on each call, since a page swaps its
   * frames as it goes.
   * @param {Frame} frame - The frame to start from.
   * @returns {Promise<Frame[]>} The frame and every showing frame inside it.
   */
  withinFrame = async (frame: Frame): Promise<Frame[]> => {
    const children = frame.childFrames(),
      showing = await Promise.all(
        children.map(async (child) => {
          const shows = await isShowing(child);
          return shows;
        }),
      ),
      inner = await Promise.all(
        children
          .filter((_child, index) => showing[index] === true)
          .map(async (child) => {
            const within = await withinFrame(child);
            return within;
          }),
      );
    return [frame, ...inner.flat()];
  },
  /**
   * Every frame of a page that shows now.
   * @param {Page} page - The page.
   * @returns {Promise<Frame[]>} The page's own frame first, then the frames inside it, in document order.
   */
  framesOf = async (page: Page): Promise<Frame[]> => {
    const frames = await withinFrame(page.mainFrame());
    return frames;
  },
  /**
   * Which frame holds the `nth` match when the matches are counted across frames, in order.
   * @param {readonly number[]} counts - How many matches each frame has.
   * @param {number} nth - Which match, counting from 0 over all the frames.
   * @param {number} [frame] - Where to start counting; used by the recursion.
   * @returns {Picked | null} The frame's place in `counts` and the match's place in that frame; null when there are fewer matches.
   */
  pickFrame = (counts: readonly number[], nth: number, frame = FIRST): Picked | null => {
    if (frame >= counts.length) {
      return null;
    }
    const count = counts[frame] ?? NONE;
    if (nth < count) {
      return { frame, nth };
    }
    return pickFrame(counts, nth - count, frame + NEXT);
  },
  /**
   * How many elements in a frame match a target; none for a frame that has just gone away.
   * @param {Frame} frame - The frame.
   * @param {ByRole} target - The role and exact name.
   * @returns {Promise<number>} The count.
   */
  countIn = async (frame: Frame, target: ByRole): Promise<number> => {
    const count = await matching(frame, target)
      .count()
      .catch(() => NONE);
    return count;
  },
  /**
   * Looks once for a target in the page and then its frames.
   * @param {Page} page - The page.
   * @param {ByRole} target - The role, exact name and which of several (counted across frames).
   * @returns {Promise<Located | null>} The element and its frame; null when no frame has it.
   */
  lookOnce = async (page: Page, target: ByRole): Promise<Located | null> => {
    const frames = await framesOf(page),
      counts = await Promise.all(
        frames.map(async (frame) => {
          const count = await countIn(frame, target);
          return count;
        }),
      ),
      picked = pickFrame(counts, target.nth ?? FIRST),
      frame = frames[picked?.frame ?? FIRST];
    if (!picked || !frame) {
      return null;
    }
    return { frame, locator: matching(frame, target).nth(picked.nth) };
  },
  /**
   * Looks for a target until it is found or the time is up.
   * @param {Page} page - The page.
   * @param {ByRole} target - The role, exact name and which of several.
   * @param {number} deadline - When to give up, on `performance.now()`'s clock.
   * @returns {Promise<Located | null>} The element and its frame; null when it never showed up.
   */
  lookUntil = async (page: Page, target: ByRole, deadline: number): Promise<Located | null> => {
    const found = await lookOnce(page, target);
    if (found || performance.now() >= deadline) {
      return found;
    }
    await page.waitForTimeout(POLL_MS);
    return lookUntil(page, target, deadline);
  },
  /**
   * Finds a target on the page, or in a frame of it, waiting for it to appear.
   * @param {Page} page - The page.
   * @param {ByRole} target - The role, exact name and which of several; counted in the page first, then each frame in turn.
   * @param {number} waitMs - How long to wait for it.
   * @returns {Promise<Located | null>} The element and its frame; null when it didn't show up in time.
   */
  findTarget = async (page: Page, target: ByRole, waitMs: number): Promise<Located | null> => {
    const found = await lookUntil(page, target, performance.now() + waitMs);
    return found;
  },
  /**
   * Scrolls the frames holding a frame into view, outermost first. A frame that is off screen
   * doesn't paint, so an element inside it never settles enough to be scrolled to or clicked.
   * @param {Frame} frame - The frame the element is in.
   * @param {number} timeout - How long each scroll may take.
   * @returns {Promise<void>} Resolves once the frame is on screen.
   */
  reveal = async (frame: Frame, timeout: number): Promise<void> => {
    const parent = frame.parentFrame(),
      holder = parent && (await frame.frameElement());
    if (!parent || !holder) {
      return;
    }
    await reveal(parent, timeout);
    await holder.scrollIntoViewIfNeeded({ timeout });
  },
  /**
   * What a frame shows as snapshot text; nothing for a frame that has gone away or has no body.
   * @param {Frame} frame - The frame.
   * @returns {Promise<string>} Its aria snapshot.
   */
  snapshotOf = async (frame: Frame): Promise<string> => {
    const text = await frame
      .locator("body")
      .ariaSnapshot({ timeout: BOX_TIMEOUT_MS })
      .catch(() => "");
    return text;
  },
  /**
   * A frame's snapshot as a block of the page's: its address, without any query, with its
   * controls under it.
   * @param {string} url - The frame's url.
   * @param {string} text - The frame's snapshot.
   * @returns {string} The block.
   */
  blockOf = (url: string, text: string): string => {
    const [address = ""] = url.split(QUERY),
      lines = text.split("\n").map((line) => `${INDENT}${line}`);
    return [`- frame ${JSON.stringify(address)}:`, ...lines].join("\n");
  },
  /**
   * A frame's block of the screen's text.
   * @param {Frame} frame - The frame.
   * @returns {Promise<string>} The block; empty for a frame that shows nothing.
   */
  frameBlock = async (frame: Frame): Promise<string> => {
    const text = await snapshotOf(frame);
    if (text === "") {
      return "";
    }
    return blockOf(frame.url(), text);
  },
  /**
   * The screen as text: the page's snapshot, then a block for each frame that shows something,
   * in document order. A control in a block counts after the page's own, as `findTarget` counts.
   * @param {Page} page - The page.
   * @returns {Promise<string>} The text.
   */
  screenText = async (page: Page): Promise<string> => {
    const [, ...inner] = await framesOf(page),
      [own, blocks] = await Promise.all([
        page.locator("body").ariaSnapshot(),
        Promise.all(
          inner.map(async (frame) => {
            const block = await frameBlock(frame);
            return block;
          }),
        ),
      ]);
    return [own, ...blocks.filter((block) => block !== "")].join("\n");
  },
  /**
   * Where a snapshot's control is on screen.
   * @param {Page} page - The page.
   * @param {Named} named - The control.
   * @returns {Promise<Control | null>} The control with its box, or null when it has none (hidden, or gone).
   */
  locate = async (page: Page, named: Named): Promise<Control | null> => {
    const found = await findTarget(page, named, NONE),
      box = await found?.locator.boundingBox({ timeout: BOX_TIMEOUT_MS }).catch(() => null);
    if (!box) {
      return null;
    }
    return { name: named.name, nth: named.nth, rect: rounded(box), role: named.role };
  },
  /**
   * The controls a screen's text names, each with its box on the page, looked up in parallel.
   * @param {Page} page - The page the text was read from.
   * @param {string} text - From `screenText`.
   * @returns {Promise<Control[]>} The controls that have a box, in reading order.
   */
  controlsOn = async (page: Page, text: string): Promise<Control[]> => {
    const found = await Promise.all(
      snapshotControls(text).map(async (named) => {
        const located = await locate(page, named);
        return located;
      }),
    );
    return found.filter((each) => each !== null);
  };

export { blockOf, controlsOn, findTarget, pickFrame, reveal, screenText };
export type { Located };
