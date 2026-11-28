/**
 * The cursor pass: where the pointer is on the film. It keys the pointer resting, gliding to
 * each action's pointer so it arrives just before the action, and pressed during a click.
 * The renderer eases between keys, so a glide is two keys: where it leaves and where it lands.
 */
import type { ActionEvent, Point } from "#formats/timeline";
import { drawing, film } from "#passes/look";
import type { CursorKey } from "#formats/composition";
import type { Pass } from "#contracts/plugins";
import { centre } from "#core/geometry";
import { shownActions } from "#formats/events";

/** The film a stop is placed on. */
type Film = ReturnType<typeof film>;

/** One action's moment on the film and where its pointer lands on the canvas. */
interface Stop {
  at: number;
  click: boolean;
  point: Point;
}

const ARRIVE_EARLY = 200,
  FILM_START = 0,
  GLIDE = 600,
  LAST = -1,
  MS_PER_SECOND = 1000,
  PRESS = 150,
  VERSION = 1,
  /**
   * Where and when the cursor stops for an action, when it has a pointer.
   * @param {Film} on - The film.
   * @param {ActionEvent} action - An action that worked.
   * @returns {Stop[]} The stop, or nothing for an action with no pointer (a key press).
   */
  stopFor = (on: Film, action: ActionEvent): Stop[] => {
    if (!action.pointer) {
      return [];
    }
    return [{ at: on.time(action.start), click: action.action.kind === "click", point: on.point(action.pointer) }];
  },
  /**
   * The keys for one stop, before any are moved to keep time running forward: leave where
   * the cursor was, land just before the action, and press and release on a click.
   * @param {Point} from - Where the cursor rests.
   * @param {Stop} stop - The stop.
   * @returns {CursorKey[]} The keys, in time order.
   */
  stopKeys = (from: Point, stop: Stop): CursorKey[] => {
    const lands = stop.at - ARRIVE_EARLY,
      keys: CursorKey[] = [
        { at: lands - GLIDE, ...from },
        { at: lands, ...stop.point },
      ];
    if (stop.click) {
      keys.push({ at: stop.at, down: true, ...stop.point }, { at: stop.at + PRESS, ...stop.point });
    }
    return keys;
  },
  /**
   * Adds keys after the ones so far, keeping each at least a frame after the last. A
   * leaving key with no room is dropped: the cursor is already resting there.
   * @param {CursorKey[]} keys - The keys so far, ending where the cursor rests.
   * @param {CursorKey[]} next - One stop's keys, the leaving key first.
   * @param {number} frame - One frame, in milliseconds.
   * @returns {CursorKey[]} All the keys.
   */
  append = (keys: readonly CursorKey[], next: readonly CursorKey[], frame: number): CursorKey[] => {
    const out = [...keys],
      [leaving, ...rest] = next,
      last = out.at(LAST);
    if (!leaving || !last) {
      return out;
    }
    if (leaving.at > last.at) {
      out.push(leaving);
    }
    for (const key of rest) {
      out.push({ ...key, at: Math.max(key.at, (out.at(LAST)?.at ?? FILM_START) + frame) });
    }
    return out;
  },
  /**
   * Keys the cursor from the film's start through every stop.
   * @param {Point} rest - Where the cursor starts.
   * @param {Stop[]} stops - The stops, in order.
   * @param {number} frame - One frame, in milliseconds.
   * @returns {CursorKey[]} The keys, in time order.
   */
  keysFor = (rest: Point, stops: readonly Stop[], frame: number): CursorKey[] => {
    let keys: CursorKey[] = [{ at: FILM_START, ...rest }];
    for (const stop of stops) {
      const from = keys.at(LAST) ?? { at: FILM_START, ...rest };
      keys = append(keys, stopKeys({ left: from.left, top: from.top }, stop), frame);
    }
    return keys;
  },
  /**
   * The cursor pass: keys the pointer onto the composition, replacing any keys it had. It
   * starts resting in the middle of the footage.
   * @returns {Pass} The pass.
   */
  cursor = (): Pass =>
    drawing({ name: "cursor", settings: {}, uses: [], version: VERSION }, (build) => {
      const on = film(build),
        { composition } = on,
        rest = centre(composition.footage.rect),
        stops = shownActions(build.timeline).flatMap((action) => stopFor(on, action)),
        frame = Math.round(MS_PER_SECOND / composition.canvas.fps),
        keys = keysFor({ left: Math.round(rest.left), top: Math.round(rest.top) }, stops, frame);
      return { ...build, composition: { ...composition, cursor: keys } };
    });

export { cursor };
