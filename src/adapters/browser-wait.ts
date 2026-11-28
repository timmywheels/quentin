/**
 * Waiting in the browser: for a while, or until a control is on screen. The second is for work
 * that takes longer than settling allows (reading a file, a search), so the next step finds its
 * control instead of failing in a few seconds.
 */
import type { Action } from "#formats/timeline";
import type { Page } from "playwright";
import { findTarget } from "#adapters/browser-frames";

/** The control a wait is for. */
type Until = NonNullable<Extract<Action, { kind: "wait" }>["until"]>;

const ONE_MS = 1,
  /**
   * The error for a control that didn't show up in time.
   * @param {Until} until - The control.
   * @param {number} ms - How long it was waited for.
   * @param {unknown} cause - What Playwright threw, or null when it only didn't appear.
   * @returns {Error} The error, naming the control.
   */
  absent = (until: Until, ms: number, cause: unknown): Error =>
    new Error(`${until.role} "${until.name}" wasn't on screen within ${String(ms)}ms.`, { cause }),
  /**
   * Waits for a control to be visible, in the page or one of its frames.
   * @param {Page} page - The page.
   * @param {Until} until - The control.
   * @param {number} ms - The longest to wait, in all.
   * @returns {Promise<void>} Resolves once visible; rejects, naming the control, when it isn't within `ms`.
   */
  untilVisible = async (page: Page, until: Until, ms: number): Promise<void> => {
    const begun = performance.now(),
      found = await findTarget(page, until, ms),
      left = Math.round(performance.now() - begun);
    if (!found) {
      throw absent(until, ms, null);
    }
    try {
      await found.locator.waitFor({ state: "visible", timeout: Math.max(ONE_MS, ms - left) });
    } catch (error) {
      throw absent(until, ms, error);
    }
  },
  /**
   * Waits: `ms` passes or, with `until`, until that control is on screen.
   * @param {Page} page - The page.
   * @param {Extract<Action, { kind: "wait" }>} action - The wait.
   * @returns {Promise<void>} Resolves once waited; rejects, naming the control, when it isn't on screen within `ms`.
   */
  waitOn = async (page: Page, { ms, until }: Extract<Action, { kind: "wait" }>): Promise<void> => {
    if (!until) {
      await page.waitForTimeout(ms);
      return;
    }
    await untilVisible(page, until, ms);
  };

export { waitOn };
