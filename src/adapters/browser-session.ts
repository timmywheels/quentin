/**
 * Starting the browser's recording session: a context that records from the moment its page
 * exists, signed in when given a storage state, with any stand-ins in place before the first call.
 */
import type { Browser, BrowserContext, Page } from "playwright";
import type { Point, Size } from "#formats/timeline";
import { mkdtemp, rm } from "node:fs/promises";
import { originOf, watch } from "#adapters/browser-watch";
import type { StandIns } from "#adapters/browser-stand-ins";
import type { Watch } from "#adapters/browser-watch";
import os from "node:os";
import path from "node:path";
import { standIn } from "#adapters/browser-stand-ins";

interface BrowserOptions {
  /**
   * Origins besides the first page's the run may go to, such as a sign-in provider's
   * ("https://accounts.google.com"). Leaving for any other stops the run.
   */
  allowedOrigins?: string[];
  headless?: boolean;
  /**
   * Text the film shows in place of what the app holds, as `{ shown: real }`: a customer's
   * email can read "priya@example.com" while the app mails a test inbox. The page's calls
   * carry the real value to the app and the stand-in back.
   */
  standIns?: StandIns;
  /** A Playwright storage state file, to start signed in. */
  storageState?: string;
  /** The folder of files the film may upload; without one, it uploads nothing. */
  uploads?: string;
  viewport?: Size;
}


/** What is open while the surface records. */
interface Session {
  /** `performance.now()` when the last action began: settling waits for the requests it started. */
  acted: number;
  /** The origins the page may be on: the first page's, then those allowed. */
  allowed: Set<string>;
  browser: Browser;
  context: BrowserContext;
  /** The first page's origin, where `where` is a path alone. */
  home: string;
  page: Page;
  /** Where the mouse is: each glide starts from here. */
  pointer: Point;
  /** `performance.now()` when the page, and so the recording, began. */
  started: number;
  /** The uploads folder, or "" for none. */
  uploads: string;
  /** A folder of our own for Playwright to write the recording into. */
  videos: string;
  watched: Watch;
}

const HALF = 2,
  /**
   * Closes the session's browser and deletes its recording folder, once the footage is saved.
   * @param {Session} session - The session.
   * @returns {Promise<void>} Nothing.
   */
  endSession = async (session: Session): Promise<void> => {
    await session.browser.close();
    await rm(session.videos, { force: true, recursive: true });
  },
  /**
   * The middle of the viewport: where the mouse starts, so the first glide comes from somewhere natural.
   * @param {Size} viewport - The viewport.
   * @returns {Point} Its centre.
   */
  middle = (viewport: Size): Point => ({ left: Math.round(viewport.width / HALF), top: Math.round(viewport.height / HALF) }),
  /**
   * Opens the context's page once its stand-ins are in place, so its first call is rewritten too.
   * @param {BrowserContext} context - The recording context.
   * @param {StandIns} standIns - The stand-ins, or none.
   * @returns {Promise<Page>} The page.
   */
  pageWithStandIns = async (context: BrowserContext, standIns: StandIns): Promise<Page> => {
    await standIn(context, standIns);
    const page = await context.newPage();
    return page;
  },
  /**
   * The context option that signs the browser in, when a storage state was given.
   * @param {string} file - A storage state file, or "" for none.
   * @returns {{ storageState?: string }} The option, or nothing.
   */
  storage = (file: string): { storageState?: string } => {
    if (file === "") {
      return {};
    }
    return { storageState: file };
  },
  /**
   * Opens a page that records itself, at the viewport's size, from the moment it exists,
   * watching its requests and where it goes from then on.
   * @param {Browser} opened - A launched Chromium.
   * @param {Required<BrowserOptions>} settings - The viewport, and a storage state or "".
   * @returns {Promise<Session>} The session, its clock started with the recording.
   */
  startSession = async (opened: Browser, settings: Required<BrowserOptions>): Promise<Session> => {
    const videos = await mkdtemp(path.join(os.tmpdir(), "quentin-browser-"));
    try {
      const context = await opened.newContext({
          recordVideo: { dir: videos, size: settings.viewport },
          viewport: settings.viewport,
          ...storage(settings.storageState),
        }),
        page = await pageWithStandIns(context, settings.standIns),
        started = performance.now(),
        allowed = new Set(settings.allowedOrigins.map((origin) => originOf(origin)));
      return {
        acted: started,
        allowed,
        browser: opened,
        context,
        home: "",
        page,
        pointer: middle(settings.viewport),
        started,
        uploads: settings.uploads,
        videos,
        watched: watch(page, () => allowed),
      };
    } catch (error) {
      await rm(videos, { force: true, recursive: true });
      throw error;
    }
  };

export { endSession, startSession };
export type { BrowserOptions, Session };
