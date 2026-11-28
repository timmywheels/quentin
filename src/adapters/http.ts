import { fieldsOf, isRecord } from "#core/json";
import { setTimeout as pause } from "node:timers/promises";

/**
 * What every vendor adapter needs from HTTP: a request that waits and tries again while the
 * vendor is busy (429, 5xx, Anthropic's 529 "overloaded"), and an error that says who
 * refused and why when it won't succeed. Also the checks for arrays in untyped JSON.
 */

interface Request {
  /** Bodies, headers and method, as fetch takes them. */
  init: RequestInit;
  url: string;
  /** Who is being called, for error messages: "Anthropic", "Slack". */
  vendor: string;
}

const ATTEMPTS = 4,
  FIRST_WAIT_MS = 1000,
  GROWTH = 2,
  LONGEST_WAIT_MS = 60_000,
  MS_PER_SECOND = 1000,
  DETAIL_LENGTH = 300,
  TOO_MANY_REQUESTS = 429,
  SERVER_ERROR = 500,
  FIRST_ATTEMPT = 1,
  NONE = 0,
  /**
   * Whether a value is an array of strings.
   * @param {unknown} value - Anything parsed from JSON.
   * @returns {boolean} True when every entry is a string.
   */
  isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every((entry) => typeof entry === "string"),
  /**
   * Whether a value is an array of numbers.
   * @param {unknown} value - Anything parsed from JSON.
   * @returns {boolean} True when every entry is a number.
   */
  isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((entry) => typeof entry === "number"),
  /**
   * Whether a status means the vendor is busy and the same request may work later.
   * @param {number} status - The HTTP status.
   * @returns {boolean} True for 429 and every 5xx (Anthropic says "overloaded" with 529).
   */
  isBusy = (status: number): boolean => status === TOO_MANY_REQUESTS || status >= SERVER_ERROR,
  /**
   * How long to wait before trying again: what the vendor asked for in Retry-After, or a
   * doubling wait (1s, 2s, 4s). Never longer than a minute, so a run can't hang on it.
   * @param {number} attempt - The attempt that just failed, from 1.
   * @param {string | null} retryAfter - The Retry-After header, in seconds.
   * @returns {number} Milliseconds to wait.
   */
  retryDelay = (attempt: number, retryAfter: string | null): number => {
    const asked = Number(retryAfter ?? Number.NaN) * MS_PER_SECOND;
    if (retryAfter !== null && retryAfter.trim() !== "" && Number.isFinite(asked) && asked >= NONE) {
      return Math.min(asked, LONGEST_WAIT_MS);
    }
    return Math.min(FIRST_WAIT_MS * GROWTH ** (attempt - FIRST_ATTEMPT), LONGEST_WAIT_MS);
  },
  /**
   * Parses JSON, or gives null for text that isn't.
   * @param {string} text - Maybe JSON.
   * @returns {unknown} The parsed value, or null.
   */
  parseOrNull = (text: string): unknown => {
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  },
  /**
   * The part of an error body worth showing: the vendor's own message when the body is JSON
   * in one of the usual shapes, otherwise the start of the text.
   * @param {string} body - The response body.
   * @returns {string} One readable line.
   */
  errorDetail = (body: string): string => {
    const parsed = parseOrNull(body),
      start = body.trim().slice(NONE, DETAIL_LENGTH),
      { detail, error, message } = fieldsOf(parsed),
      nested = [error, detail].find((part) => isRecord(part) && typeof part.message === "string"),
      flat = [message, error, detail].find((part) => typeof part === "string");
    if (isRecord(nested)) {
      return [nested.type, nested.status, nested.message].filter((part) => typeof part === "string").join(": ");
    }
    if (typeof flat === "string") {
      return flat;
    }
    return start;
  },
  /**
   * Sends one request. When the network drops it (a reset connection, a socket closed half
   * way through a long call), waits to try again while attempts remain, and otherwise says
   * who couldn't be reached.
   * @param {Request} request - What to send.
   * @param {number} thisAttempt - This attempt's number, from 1.
   * @returns {Promise<Response | null>} The response, whatever its status, or null to try again.
   */
  attempt = async (request: Request, thisAttempt: number): Promise<Response | null> => {
    try {
      return await fetch(request.url, request.init);
    } catch (error) {
      if (thisAttempt >= ATTEMPTS) {
        throw new Error(`Couldn't reach ${request.vendor} at ${new URL(request.url).host}: ${String(error)}`, { cause: error });
      }
      await pause(retryDelay(thisAttempt, null));
      return null;
    }
  },
  /**
   * Sends a request, trying again while the vendor is busy or the network drops it.
   * @param {Request} request - What to send.
   * @param {number} tried - Attempts made before this one.
   * @returns {Promise<Response>} A response with a 2xx status.
   */
  sendFrom = async (request: Request, tried: number): Promise<Response> => {
    const thisAttempt = tried + FIRST_ATTEMPT,
      response = await attempt(request, thisAttempt);
    if (!response) {
      return sendFrom(request, thisAttempt);
    }
    if (response.ok) {
      return response;
    }
    if (isBusy(response.status) && thisAttempt < ATTEMPTS) {
      // Read to the end so the connection is freed; cancelling the stream can hang.
      await response.arrayBuffer();
      await pause(retryDelay(thisAttempt, response.headers.get("retry-after")));
      return sendFrom(request, thisAttempt);
    }
    throw new Error(`${request.vendor} answered ${String(response.status)}: ${errorDetail(await response.text())}`);
  },
  /**
   * Sends a request, trying again (up to four attempts in all) while the vendor is busy or
   * the network drops it.
   * @param {Request} request - What to send.
   * @returns {Promise<Response>} A response with a 2xx status.
   */
  send = async (request: Request): Promise<Response> => {
    const response = await sendFrom(request, NONE);
    return response;
  },
  /**
   * Sends a request and reads its JSON body.
   * @param {Request} request - What to send.
   * @returns {Promise<unknown>} The parsed body, still to be checked.
   */
  sendJson = async (request: Request): Promise<unknown> => {
    const response = await send(request),
      text = await response.text();
    try {
      return JSON.parse(text);
    } catch {
      throw new Error(`${request.vendor} answered with something other than JSON: ${text.slice(NONE, DETAIL_LENGTH)}`);
    }
  };

export { errorDetail, isNumbers, isStrings, retryDelay, send, sendJson };
export type { Request };
