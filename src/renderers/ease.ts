/**
 * Motion as ffmpeg expressions. The cursor and the camera are keyframed in the composition;
 * ffmpeg evaluates an expression per frame, so each moving value becomes one piecewise
 * expression over time that eases from key to key. It is a flat sum of
 * "this stretch is active × its value" terms rather than nested ifs, so a film with hundreds
 * of keys doesn't nest hundreds deep.
 */
import type { Ms } from "#formats/timeline";

/** A value at a moment on the film's clock. */
interface Key {
  at: Ms;
  value: number;
}

/** A stretch of the film's clock: from `at`, for `duration`. */
interface Window {
  at: Ms;
  duration: Ms;
}

const MS_PER_SECOND = 1000,
  DECIMALS = 3,
  LAST = -1,
  NONE = 0,
  SECOND = 1,
  /**
   * A number as an expression term: rounded, and bracketed when negative so "a+-b" never appears.
   * @param {number} value - Any number.
   * @returns {string} The term.
   */
  term = (value: number): string => {
    const text = String(Number(value.toFixed(DECIMALS)));
    if (value < NONE) {
      return `(${text})`;
    }
    return text;
  },
  /**
   * A film time in seconds, rounded as an expression writes it.
   * @param {Ms} ms - Milliseconds.
   * @returns {number} Seconds, to the millisecond.
   */
  rounded = (ms: Ms): number => Number((ms / MS_PER_SECOND).toFixed(DECIMALS)),
  /**
   * A film time in seconds, as ffmpeg's expressions count it.
   * @param {Ms} ms - Milliseconds.
   * @returns {string} Seconds.
   */
  seconds = (ms: Ms): string => term(rounded(ms)),
  /**
   * Whether time is inside a stretch: 1 inside, 0 outside, the end excluded so stretches
   * that meet never both count.
   * @param {string} time - The expression for now, in seconds.
   * @param {Ms} from - Start of the stretch.
   * @param {Ms} to - End of the stretch.
   * @returns {string} The expression.
   */
  during = (time: string, from: Ms, to: Ms): string => `gte(${time},${seconds(from)})*lt(${time},${seconds(to)})`,
  /**
   * The value easing (smoothstep: slow out, slow in) from one key to the next.
   * @param {string} time - The expression for now, in seconds.
   * @param {Key} from - The key it leaves.
   * @param {Key} to - The key it reaches, at a later moment once both are rounded as written.
   * @returns {string} The expression, valid between the two keys.
   */
  glide = (time: string, from: Key, to: Key): string => {
    const progress = `((${time}-${seconds(from.at)})/${term(rounded(to.at) - rounded(from.at))})`;
    if (from.value === to.value) {
      return term(from.value);
    }
    return `(${term(from.value)}+${term(to.value - from.value)}*${progress}*${progress}*(3-2*${progress}))`;
  },
  /**
   * One value over the whole film: held at the first key before it, eased between keys,
   * held at the last key after it.
   * @param {Key[]} keys - In time order. Keys at the same moment jump.
   * @param {string} time - The expression for now, in seconds (`t`, or a frame count over the rate).
   * @returns {string} The expression; the bare value when there is one key or none move.
   */
  eased = (keys: readonly Key[], time: string): string => {
    const [first] = keys,
      last = keys.at(LAST),
      stretches = keys.slice(SECOND).flatMap((to, index) => {
        const from = keys[index];
        /* Compared as written: keys under half a millisecond apart round to one moment, and a
           stretch of no length would divide by zero (NaN for the whole film). */
        if (!from || rounded(to.at) <= rounded(from.at)) {
          return [];
        }
        return [`${during(time, from.at, to.at)}*${glide(time, from, to)}`];
      });
    if (!first || !last) {
      throw new Error("A moving value needs at least one key.");
    }
    if (keys.every((key) => key.value === first.value)) {
      return term(first.value);
    }
    return [`lt(${time},${seconds(first.at)})*${term(first.value)}`, ...stretches, `gte(${time},${seconds(last.at)})*${term(last.value)}`].join("+");
  },
  /**
   * Whether time is inside any of some stretches, for a filter's `enable` option.
   * @param {Window[]} windows - Stretches that don't overlap.
   * @param {string} time - The expression for now, in seconds.
   * @returns {string} 1 inside one, 0 outside all; "0" when there are none.
   */
  within = (windows: readonly Window[], time: string): string => {
    if (windows.length === NONE) {
      return "0";
    }
    return windows.map((window) => during(time, window.at, window.at + window.duration)).join("+");
  };

export { eased, seconds, term, within };
export type { Key, Window };
