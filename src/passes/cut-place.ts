/**
 * Placing script lines on the film, one after another. A line on an action leads it: it
 * starts early enough, or the picture holds before the action long enough, that the action
 * starts just before the line ends. Every other line starts at its moment, or once the line
 * before has been said.
 *
 * Due times are on the film's clock before any holds; `at` times include them.
 */
import type { ActionEvent, Ms } from "#formats/timeline";
import type { Hold } from "#passes/cut-footage";
import type { Line } from "#formats/script";

/** A script line with when it is due on the cut film and how long it takes to say. */
interface Cue {
  /** The action it is anchored on, when it is: its `why` titles a chapter. */
  action: ActionEvent | null;
  due: Ms;
  line: Line;
  ms: Ms;
  /** The earliest it may start, before holds: once the action before its own has played out. */
  ready: Ms;
}

/** A cue with the moment it actually starts, once earlier lines have had their time. */
interface Placed extends Cue {
  at: Ms;
}

/** Where placing has got to: when the next line may start, the last action a line led, and the holds so far. */
interface Placing {
  free: Ms;
  holds: Hold[];
  led: Ms;
  placed: Placed[];
  shift: Ms;
}

/** A pause between lines so one sentence doesn't run into the next; also kept after the last word. */
const BREATH = 250,
  /*
   * A line on an action leads it: the action starts this long before the line ends, so the
   * viewer hears what to do, then sees it done as the sentence closes.
   */
  LAND = 300,
  FILM_START = 0,
  NO_TIME = 0,
  NOTHING_LED = -1,
  /**
   * Whether a line leads its action: it is on one, and no line before it has led that moment.
   * A second line on the same action follows it instead, since the action has already played.
   * @param {Cue} cue - The line.
   * @param {Placing} placing - Where placing has got to.
   * @returns {boolean} True when the line leads.
   */
  leads = (cue: Cue, placing: Placing): boolean => cue.action !== null && cue.due > placing.led,
  /**
   * How long a leading line runs before its action starts.
   * @param {Cue} cue - The line.
   * @returns {Ms} The time from the line's start to the action's.
   */
  leadOf = (cue: Cue): Ms => Math.max(NO_TIME, cue.ms - LAND),
  /**
   * When a line starts: a breath after the line before it. A leading line also waits for the
   * action before its own, and otherwise starts early enough to land its action; any other
   * line starts at its moment.
   * @param {Cue} cue - The line.
   * @param {Placing} placing - Where placing has got to.
   * @returns {Ms} The film time it starts, with holds.
   */
  startOf = (cue: Cue, placing: Placing): Ms => {
    if (leads(cue, placing)) {
      return Math.max(placing.free, cue.ready + placing.shift, cue.due + placing.shift - leadOf(cue));
    }
    return Math.max(placing.free, cue.due + placing.shift);
  },
  /**
   * When a line's moment plays, given its start: a leading line lands its action just before
   * it ends; an open or close line's moment waits for it. A following line has no say, so it
   * never holds the picture after its action.
   * @param {Cue} cue - The line.
   * @param {Placing} placing - Where placing has got to.
   * @param {Ms} at - When the line starts.
   * @returns {Ms} The film time its moment plays, with holds.
   */
  momentOf = (cue: Cue, placing: Placing, at: Ms): Ms => {
    if (leads(cue, placing)) {
      return at + leadOf(cue);
    }
    if (cue.action) {
      return cue.due + placing.shift;
    }
    return at;
  },
  /**
   * Places one line after the ones before it, holding the picture at its moment for as long
   * as the line needs that moment to wait.
   * @param {Placing} placing - Where placing has got to. Changed in place.
   * @param {Cue} cue - The next line, by due time.
   * @returns {void} Nothing.
   */
  placeOne = (placing: Placing, cue: Cue): void => {
    const at = startOf(cue, placing),
      wait = momentOf(cue, placing, at) - cue.due - placing.shift;
    if (wait > NO_TIME) {
      placing.holds.push({ at: cue.due, duration: wait });
      placing.shift += wait;
    }
    if (leads(cue, placing)) {
      placing.led = cue.due;
    }
    placing.placed.push({ ...cue, at });
    placing.free = at + cue.ms + BREATH;
  },
  /**
   * Places every line in turn.
   * @param {Cue[]} cues - The lines, by due time.
   * @returns {Placing} Each line's start, the holds, and their total.
   */
  place = (cues: readonly Cue[]): Placing => {
    const placing: Placing = { free: FILM_START, holds: [], led: NOTHING_LED, placed: [], shift: NO_TIME };
    for (const cue of cues) {
      placeOne(placing, cue);
    }
    return placing;
  };

export { BREATH, place };
export type { Cue, Placed };
