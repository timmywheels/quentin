/**
 * Stand-ins: text the film shows in place of what the app really holds. A demo's customer
 * can be "priya@example.com" on screen while the app sends her mail to a test inbox that
 * delivers nowhere. The page's own requests (fetch and XHR) carry the real value to the app,
 * and its answers carry the stand-in back, so everything the page draws and everything typed
 * into it reads as the stand-in, and the timeline records only the stand-in.
 */
import type { BrowserContext, Request, Route } from "playwright";

/** Each stand-in the film shows, with the real value the app gets in its place. */
type StandIns = Record<string, string>;

/** A replacement: the text to find and what goes in its place. */
type Swap = readonly [string, string];

/* The page's own calls to the app; documents, scripts and styles never carry a customer's details. */
const CALLS: ReadonlySet<string> = new Set(["fetch", "xhr"]),
  NONE = 0,
  /* A stream is never fully read, so it can't be rewritten: it goes straight through. */
  STREAM = "text/event-stream",
  /* Answers that are text. Anything else (an image, a PDF) goes through as it came. */
  TEXT = /^(?:text\/|application\/(?:[\w.+-]*\+)?json)/u,
  /**
   * The request's headers without its length, which no longer fits a rewritten body.
   * @param {Request} request - The request.
   * @returns {Promise<Record<string, string>>} The headers to send.
   */
  headersOf = async (request: Request): Promise<Record<string, string>> => {
    const headers = await request.allHeaders();
    return Object.fromEntries(Object.entries(headers).filter(([name]) => name.toLowerCase() !== "content-length"));
  },
  /**
   * The address of the page a request came from, or "" when it came from no page (a worker).
   * @param {Request} request - The request.
   * @returns {string} The page's address.
   */
  pageOf = (request: Request): string => {
    try {
      return request.frame().page().url();
    } catch {
      return "";
    }
  },
  /**
   * Whether a request goes to the page's own host, on any port: an app and its API often run
   * on two ports of one host (localhost:3000 and localhost:8000). Never, when either isn't an address.
   * @param {string} url - A request's address.
   * @param {string} page - The page's address.
   * @returns {boolean} True when both are on one host.
   */
  sameHost = (url: string, page: string): boolean => {
    if (!URL.canParse(url) || !URL.canParse(page)) {
      return false;
    }
    return new URL(url).hostname === new URL(page).hostname;
  },
  /**
   * Whether a request is one the stand-ins rewrite: the page's own call to its app's host
   * (never a third party's, such as a payment provider's), and not a stream.
   * @param {Request} request - The request.
   * @returns {boolean} True to rewrite it.
   */
  isRewritten = (request: Request): boolean =>
    CALLS.has(request.resourceType()) && sameHost(request.url(), pageOf(request)) && !(request.headers().accept ?? "").includes(STREAM),
  /**
   * Each swap, as written and as a URL writes it, so a search for the stand-in reaches the app too.
   * @param {Swap[]} swaps - From what to what.
   * @returns {Swap[]} The swaps, with their URL-encoded forms where those differ.
   */
  withEncoded = (swaps: Swap[]): Swap[] =>
    swaps.flatMap(([from, to]) => {
      const encodedFrom = encodeURIComponent(from);
      if (encodedFrom === from) {
        return [[from, to]];
      }
      return [
        [from, to],
        [encodedFrom, encodeURIComponent(to)],
      ];
    }),
  /**
   * Replaces every swap's text in a string, the longest first so one stand-in that holds
   * another is swapped whole.
   * @param {string} text - The text.
   * @param {Swap[]} swaps - From what to what.
   * @returns {string} The text with every swap made.
   */
  swapped = (text: string, swaps: Swap[]): string => {
    const ordered = withEncoded(swaps).toSorted(([one], [other]) => other.length - one.length);
    let result = text;
    for (const [from, to] of ordered) {
      result = result.replaceAll(from, to);
    }
    return result;
  },
  /**
   * Text going to the app: each stand-in becomes the real value.
   * @param {string} text - A URL or a request body.
   * @param {StandIns} standIns - The stand-ins.
   * @returns {string} The text the app gets.
   */
  toApp = (text: string, standIns: StandIns): string => swapped(text, Object.entries(standIns)),
  /**
   * Text coming from the app: each real value becomes its stand-in.
   * @param {string} text - An answer's body.
   * @param {StandIns} standIns - The stand-ins.
   * @returns {string} The text the page gets.
   */
  toFilm = (text: string, standIns: StandIns): string =>
    swapped(
      text,
      Object.entries(standIns).map(([shown, real]): Swap => [real, shown]),
    ),
  /**
   * Sends a call on with the real values, and hands the page an answer with the stand-ins.
   * @param {Route} route - The intercepted call.
   * @param {StandIns} standIns - The stand-ins.
   * @returns {Promise<void>} Resolves once the page has its answer.
   */
  rewrite = async (route: Route, standIns: StandIns): Promise<void> => {
    const request = route.request(),
      body = request.postData(),
      response = await route.fetch({ headers: await headersOf(request), url: toApp(request.url(), standIns), ...(body !== null && { postData: toApp(body, standIns) }) }),
      type = response.headers()["content-type"] ?? "";
    if (!TEXT.test(type)) {
      await route.fulfill({ response });
      return;
    }
    await route.fulfill({ body: toFilm(await response.text(), standIns), response });
  },
  /**
   * Puts the stand-ins in place for every page of a context. With none, it does nothing.
   * @param {BrowserContext} context - The context.
   * @param {StandIns} standIns - The stand-ins.
   * @returns {Promise<void>} Resolves once the context rewrites its calls.
   */
  standIn = async (context: BrowserContext, standIns: StandIns): Promise<void> => {
    if (Object.keys(standIns).length === NONE) {
      return;
    }
    await context.route("**/*", async (route) => {
      if (!isRewritten(route.request())) {
        await route.fallback();
        return;
      }
      try {
        await rewrite(route, standIns);
      } catch {
        /* A call that can't be rewritten (it failed, or the page closed) goes on as it was:
           a route handler that throws would stop the whole run. */
        await route.continue().catch(() => null);
      }
    });
  };

export { sameHost, standIn, toApp, toFilm };
export type { StandIns };
