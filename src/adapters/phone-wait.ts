/**
 * Waiting for a phone screen: until it stops changing after an action, until an app that was
 * just launched has drawn something, and until a control shows up. Each polls, in short
 * steps, for a bounded time.
 */
import type { Action } from "#formats/timeline";
import { setTimeout as pause } from "node:timers/promises";

/** A wait's control: by role and name. */
type Until = NonNullable<Extract<Action, { kind: "wait" }>["until"]>;

/** Long enough for a frame of an animation to change the tree, short enough not to pad the film. */
const POLL_MS = 250,
  /**
   * Whether `find` finds a control now, as `untilShown` reads it.
   * @param {(target: Until) => Promise<unknown>} find - Finds a control, throwing when it isn't there.
   * @param {Until} until - The control.
   * @returns {Promise<string>} "found", or "" while it isn't there.
   */
  foundNow = async (find: (target: Until) => Promise<unknown>, until: Until): Promise<string> => {
    try {
      await find(until);
      return "found";
    } catch {
      return "";
    }
  },
  /**
   * Polls until a read says something, or the time is up.
   * @param {() => Promise<string>} look - Reads the screen's text; "" while there is none.
   * @param {number} until - When to give up, on `performance.now()`'s clock.
   * @returns {Promise<void>} Resolves once there is something.
   */
  shownFrom = async (look: () => Promise<string>, until: number): Promise<void> => {
    if ((await look()) !== "" || performance.now() >= until) {
      return;
    }
    await pause(POLL_MS);
    await shownFrom(look, until);
  },
  /**
   * Polls until two reads in a row agree, or the time is up.
   * @param {() => Promise<string>} look - Reads the screen as a comparable string.
   * @param {string} last - What the previous read saw.
   * @param {number} until - When to give up, on `performance.now()`'s clock.
   * @returns {Promise<void>} Resolves once still.
   */
  stillFrom = async (look: () => Promise<string>, last: string, until: number): Promise<void> => {
    await pause(POLL_MS);
    const seen = await look();
    if (seen === last || performance.now() >= until) {
      return;
    }
    await stillFrom(look, seen, until);
  },
  /**
   * Waits until the screen shows something.
   * @param {() => Promise<string>} look - Reads the screen's text; "" while there is none.
   * @param {number} limitMs - The longest to wait.
   * @returns {Promise<void>} Resolves once there is something, or at the limit.
   */
  untilShown = async (look: () => Promise<string>, limitMs: number): Promise<void> => {
    await shownFrom(look, performance.now() + limitMs);
  },
  /**
   * Waits until the screen stops changing.
   * @param {() => Promise<string>} look - Reads the screen as a comparable string.
   * @param {number} limitMs - The longest to wait: a spinner or a ticking clock never stops.
   * @returns {Promise<void>} Resolves once still, or at the limit.
   */
  untilStill = async (look: () => Promise<string>, limitMs: number): Promise<void> => {
    await stillFrom(look, await look(), performance.now() + limitMs);
  },
  /**
   * Waits the given time: the "wait" action.
   * @param {number} ms - How long.
   * @returns {Promise<void>} Resolves after it.
   */
  waitMs = async (ms: number): Promise<void> => {
    await pause(ms);
  },
  /**
   * The "wait" action: `ms` passes or, with `until`, until `find` finds that control.
   * @param {Extract<Action, { kind: "wait" }>} action - The wait.
   * @param {(target: Until) => Promise<unknown>} find - Finds a control on the screen now, throwing when it isn't there.
   * @returns {Promise<void>} Resolves once waited; rejects with `find`'s error when the control never showed up.
   */
  waitFor = async ({ ms, until }: Extract<Action, { kind: "wait" }>, find: (target: Until) => Promise<unknown>): Promise<void> => {
    if (!until) {
      await waitMs(ms);
      return;
    }
    await untilShown(async () => {
      const found = await foundNow(find, until);
      return found;
    }, ms);
    // Once more, so a control that never showed up fails with what `find` says about it.
    await find(until);
  };

export { untilShown, untilStill, waitFor, waitMs };
