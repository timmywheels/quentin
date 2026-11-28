/**
 * What the browser surface watches on its page between reads: the requests in flight, so
 * settling waits for what an action started, and where the page goes, so a run that leaves
 * the app's origin stops instead of typing into someone else's page.
 */
import type { Page, Request } from "playwright";
import { setTimeout as pause } from "node:timers/promises";

/** The page's requests and where it has been, as they happen. */
interface Watch {
  /** Whether a request that started at or after `since` (on `performance.now()`'s clock) is still in flight. */
  busySince: (since: number) => boolean;
  /** Where the page went outside the allowed origins, or null while it hasn't. */
  left: () => string | null;
}

const POLL_MS = 50,
  FIRST = 0,
  /*
   * A click's handler may start its request a moment after the click returns, and the
   * request event arrives after that: the network must stay quiet this long to count.
   */
  QUIET_MS = 150,
  /**
   * The origin of a url, or "" for one without (about:blank before the first page loads).
   * @param {string} url - The url.
   * @returns {string} Its origin.
   */
  originOf = (url: string): string => {
    const { origin } = new URL(url);
    if (origin === "null") {
      return "";
    }
    return origin;
  },
  /**
   * Where the page is: its path, with the host in front when it is off the first page's
   * origin (an allowed sign-in), so the timeline never hides a hop to another site.
   * @param {string} url - The page's url.
   * @param {string} home - The first page's origin.
   * @returns {string} "/customers", or "accounts.example.com/signin".
   */
  whereOf = (url: string, home: string): string => {
    const { host, pathname } = new URL(url);
    if (originOf(url) === home) {
      return pathname;
    }
    return `${host}${pathname}`;
  },
  /**
   * Starts watching a page: its requests from now on, and every navigation of its main frame.
   * @param {Page} page - The page, before it loads anything.
   * @param {() => ReadonlySet<string>} allowed - The origins it may be on; read on each navigation.
   * @returns {Watch} What it saw.
   */
  watch = (page: Page, allowed: () => ReadonlySet<string>): Watch => {
    const inFlight = new Map<Request, number>(),
      away: string[] = [];
    page.on("request", (request) => inFlight.set(request, performance.now()));
    page.on("requestfinished", (request) => inFlight.delete(request));
    page.on("requestfailed", (request) => inFlight.delete(request));
    page.on("framenavigated", (frame) => {
      const origin = originOf(frame.url());
      if (frame === page.mainFrame() && origin !== "" && !allowed().has(origin)) {
        away.push(frame.url());
      }
    });
    return { busySince: (since) => [...inFlight.values()].some((at) => at >= since), left: () => away.at(FIRST) ?? null };
  },
  /**
   * When the network last stopped being busy: now while it is.
   * @param {boolean} busy - Whether a request is in flight.
   * @param {number} since - When it was last seen busy, or when waiting started.
   * @returns {number} The time quiet began.
   */
  quietSince = (busy: boolean, since: number): number => {
    if (busy) {
      return performance.now();
    }
    return since;
  },
  /**
   * Polls until the network has been quiet for a while, or the time is up.
   * @param {() => boolean} busy - Whether a request that counts is in flight.
   * @param {number} since - When quiet began.
   * @param {number} until - When to give up, on `performance.now()`'s clock.
   * @returns {Promise<void>} Resolves once quiet, or at the limit.
   */
  quietFrom = async (busy: () => boolean, since: number, until: number): Promise<void> => {
    const quiet = quietSince(busy(), since),
      now = performance.now();
    if (now - quiet >= QUIET_MS || now >= until) {
      return;
    }
    await pause(POLL_MS);
    await quietFrom(busy, quiet, until);
  },
  /**
   * Waits until every request started since a moment has finished, including any that
   * start while waiting. A request from before it (a poll, a stream) doesn't hold it up.
   * @param {Watch} watched - The page's watch.
   * @param {number} since - The moment, on `performance.now()`'s clock: when the last action began.
   * @param {number} limitMs - The longest to wait: a page that keeps fetching never goes quiet.
   * @returns {Promise<void>} Resolves once quiet, or at the limit.
   */
  untilQuiet = async (watched: Watch, since: number, limitMs: number): Promise<void> => {
    const now = performance.now();
    await quietFrom(() => watched.busySince(since), now, now + limitMs);
  };

export { originOf, untilQuiet, watch, whereOf };
export type { Watch };
