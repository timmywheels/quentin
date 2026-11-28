/**
 * The browser surface, through Playwright. It films a Chromium page from the moment the page
 * exists, and reads it the way a screen reader does: the aria snapshot is the screen's text,
 * and its buttons, links and fields are the controls a director may pick.
 *
 * It draws nothing. The cursor, clicks and zooms are added at render time from the rects and
 * pointers it reports.
 */
import type { Action, AssetRef, Screen, Size } from "#formats/timeline";
import type { BrowserOptions, Session } from "#adapters/browser-session";
import type { Performed, Store, Surface } from "#contracts/plugins";
import { controlsOn, screenText } from "#adapters/browser-frames";
import { endSession, startSession } from "#adapters/browser-session";
import { originOf, untilQuiet, whereOf } from "#adapters/browser-watch";
import { uploadFiles, withUploads } from "#adapters/browser-files";
import type { Browser } from "playwright";
import { chromium } from "playwright";
import { focusedOn } from "#adapters/browser-snapshot";
import { perform } from "#adapters/browser-act";


/** The surface's state between calls: what is open, and how many screenshots it has stored. */
interface State {
  /** Kept apart from the session so a launch that fails half way can still be closed. */
  browser: Browser | null;
  screens: number;
  session: Session | null;
}

const ACTIONS: readonly Action["kind"][] = ["click", "point", "type", "press", "scroll", "upload", "wait"],
  DEFAULT_VIEWPORT: Size = { height: 900, width: 1440 },
  NEXT = 1,
  NOT_STARTED = 0,
  /* Requests an action started, even a moment after it, get this long to finish (a page that
     polls never goes quiet), then transitions get this long to end, so the next screenshot
     shows the answer. */
  SETTLE_NETWORK_MS = 3000,
  SETTLE_PAUSE_MS = 400,
  /**
   * Does an action, noting when it began so settling waits for the requests it starts.
   * @param {Session} session - The open session.
   * @param {Action} action - What to do.
   * @returns {Promise<Performed>} Where it happened.
   */
  actOn = async (session: Session, action: Action): Promise<Performed> => {
    session.acted = performance.now();
    const done = await perform(session, action);
    return done;
  },
  /**
   * The open session, or a clear error when `open` hasn't run or the page has left the
   * app: nothing more is read or done on a site the film wasn't meant to be on.
   * @param {State} state - The surface's state.
   * @returns {Session} The session.
   */
  current = (state: State): Session => {
    const { session } = state,
      left = session?.watched.left() ?? null;
    if (!session) {
      throw new Error("The browser isn't open: call open(url) first.");
    }
    if (left !== null) {
      throw new Error(`The page left ${session.home} for ${left}. When that is expected (a sign-in), add ${originOf(left)} to the browser's allowedOrigins.`);
    }
    return session;
  },
  /**
   * Milliseconds since the recording began.
   * @param {Session | null} session - The open session, if any.
   * @returns {number} The time on the timeline's clock; 0 before `open`.
   */
  elapsed = (session: Session | null): number => {
    if (!session) {
      return NOT_STARTED;
    }
    return Math.round(performance.now() - session.started);
  },
  /**
   * Reads the screen: the snapshot (frames included), its controls with their boxes (looked up in parallel), and a screenshot.
   * @param {Session} session - The session.
   * @param {string} name - Where the screenshot goes in the store.
   * @param {Store} store - The store.
   * @returns {Promise<Screen>} The screen.
   */
  look = async (session: Session, name: string, store: Store): Promise<Screen> => {
    const { page } = session,
      text = await screenText(page),
      [controls, shot, focused] = await Promise.all([controlsOn(page, text), page.screenshot(), focusedOn(page)]),
      screenshot = await store.put(name, shot);
    return { controls, focused, screenshot, text, where: whereOf(page.url(), session.home) };
  },
  /**
   * Launches Chromium, opens the recording page and goes to the url. The browser is noted
   * in the state before anything else can fail, so `stop` can always close it.
   * @param {State} state - The surface's state.
   * @param {Required<BrowserOptions>} settings - The surface's settings.
   * @param {string} url - Where to go.
   * @returns {Promise<void>} Resolves once the page has loaded.
   */
  open = async (state: State, settings: Required<BrowserOptions>, url: string): Promise<void> => {
    state.browser = await chromium.launch({ headless: settings.headless });
    const session = await startSession(state.browser, settings);
    state.session = session;
    session.home = originOf(url);
    session.allowed.add(session.home);
    await session.page.mouse.move(session.pointer.left, session.pointer.top);
    await session.page.goto(url);
  },
  /**
   * Closes the page and context, which finishes the recording, and moves it into the store.
   * @param {Session} session - The session.
   * @param {Store} store - Where the footage goes.
   * @returns {Promise<AssetRef>} The footage.
   */
  saveFootage = async (session: Session, store: Store): Promise<AssetRef> => {
    const video = session.page.video();
    await session.page.close();
    await session.context.close();
    if (!video) {
      throw new Error("The browser recorded no video for this page.");
    }
    return store.take("footage.webm", await video.path());
  },
  /**
   * Waits for the page to answer the last action: its requests, then its transitions.
   * Playwright's "networkidle" can't do it: it fired when the page first loaded and doesn't
   * wait again for requests a click starts later.
   * @param {Session} session - The session.
   * @returns {Promise<void>} Resolves once settled.
   */
  settle = async (session: Session): Promise<void> => {
    await untilQuiet(session.watched, session.acted, SETTLE_NETWORK_MS);
    await session.page.waitForTimeout(SETTLE_PAUSE_MS);
  },
  /**
   * Saves the footage, then closes the browser and removes the recording folder, whatever
   * happened during the run. When `open` failed before a page existed, it closes what did
   * start and says there is no footage.
   * @param {State} state - The surface's state; emptied, so a second stop does no harm.
   * @param {Store} store - Where the footage goes.
   * @returns {Promise<AssetRef>} The footage.
   */
  stop = async (state: State, store: Store): Promise<AssetRef> => {
    const { browser: opened, session } = state;
    state.browser = null;
    state.session = null;
    if (!session) {
      await opened?.close();
      throw new Error("The browser never opened a page, so there is no footage to save.");
    }
    try {
      return await saveFootage(session, store);
    } finally {
      await endSession(session);
    }
  },
  /**
   * A browser to film: Chromium through Playwright, recording at the viewport's size.
   * @param {BrowserOptions} [options] - Headless (default true), the viewport (default 1440×900), a storage state to start signed in, an uploads folder, other origins it may visit, stand-ins.
   * @returns {Surface} The surface.
   */
  browser = (options: BrowserOptions = {}): Surface => {
    const settings: Required<BrowserOptions> = {
        allowedOrigins: options.allowedOrigins ?? [],
        headless: options.headless ?? true,
        standIns: options.standIns ?? {},
        storageState: options.storageState ?? "",
        uploads: options.uploads ?? "",
        viewport: options.viewport ?? DEFAULT_VIEWPORT,
      },
      state: State = { browser: null, screens: NOT_STARTED, session: null };
    return {
      act: async (action) => {
        const done = await actOn(current(state), action);
        return done;
      },
      actions: withUploads(ACTIONS, settings.uploads),
      kind: "browser",
      now: () => elapsed(state.session),
      open: async (url) => {
        await open(state, settings, url);
      },
      read: async (store) => {
        state.screens += NEXT;
        const screen = await look(current(state), `screens/${String(state.screens)}.png`, store);
        return screen;
      },
      settle: async () => {
        await settle(current(state));
      },
      stop: async (store) => {
        const footage = await stop(state, store);
        return footage;
      },
      uploads: async () => {
        const files = await uploadFiles(settings.uploads);
        return files;
      },
      viewport: settings.viewport,
    };
  };

export { browser };
export type { BrowserOptions } from "#adapters/browser-session";
