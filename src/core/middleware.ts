/**
 * Middleware wraps the live run: every decision a director makes and every action the
 * surface performs passes through it, outermost first. The recorder chains it; these are
 * the ones that ship: fall back to another director, retry a missed action, trace the run.
 */
import type { Action, Judgment } from "#formats/timeline";
import type { Decision, Director, Middleware, Performed, Turn } from "#contracts/plugins";
import { describeAction, repeatsLastTwo } from "#core/actions";
import { firstLine } from "#core/errors";

/** One middleware's part of a chain: it gets the input and what to pass it on to. */
type Handler<Input, Output> = (input: Input, onward: (input: Input) => Promise<Output>) => Promise<Output>;

const FIRST = 0,
  ONE = 1,
  FALLBACK_BELOW = 0.5,
  RETRY_TIMES = 2,
  DECIMALS = 2,
  /**
   * The judgment behind a decision, when it has one.
   * @param {Decision} decision - Any decision.
   * @returns {Judgment | null} The judgment, or null.
   */
  judgmentOf = (decision: Decision): Judgment | null => {
    if (decision.kind === "stuck") {
      return null;
    }
    return decision.judgment ?? null;
  },
  /**
   * A decision in plain words, for the trace.
   * @param {Decision} decision - Any decision.
   * @returns {string} One line.
   */
  describeDecision = (decision: Decision): string => {
    const judgment = judgmentOf(decision),
      sure = (judgment && ` (${judgment.model}, ${judgment.probability.toFixed(DECIMALS)})`) ?? "";
    if (decision.kind === "stuck") {
      return `Stuck: ${decision.reason}`;
    }
    if (decision.kind === "done") {
      return `Done: ${decision.evidence}${sure}`;
    }
    return `Next: ${describeAction(decision.action)}, to ${decision.why}${sure}`;
  },
  /**
   * Performs an action, trying again while tries are left.
   * @param {Action} action - The action.
   * @param {(action: Action) => Promise<Performed>} onward - What performs it.
   * @param {number} left - How many more tries after this one.
   * @returns {Promise<Performed>} What the surface reported, from the first try that worked.
   */
  attempt = async (action: Action, onward: (action: Action) => Promise<Performed>, left: number): Promise<Performed> => {
    try {
      return await onward(action);
    } catch (error) {
      if (left <= FIRST) {
        throw error;
      }
      return attempt(action, onward, left - ONE);
    }
  },
  /**
   * Chains handlers so each one gets the next as `onward`, and the last gets `last`.
   * @param {Handler[]} handlers - The handlers, outermost first.
   * @param {(input: Input) => Promise<Output>} last - What runs after every handler has passed it on.
   * @returns {(input: Input) => Promise<Output>} The whole chain.
   */
  chain = <Input, Output>(handlers: readonly Handler<Input, Output>[], last: (input: Input) => Promise<Output>): ((input: Input) => Promise<Output>) => {
    const [outer, ...inner] = handlers;
    if (!outer) {
      return last;
    }
    return async (input) => {
      const output = await outer(input, chain(inner, last));
      return output;
    };
  },
  /**
   * Runs a turn through each middleware's `decide`, outermost first, then the director.
   * @param {Middleware[]} middleware - The middleware, outermost first.
   * @param {(turn: Turn) => Promise<Decision>} last - The director.
   * @returns {(turn: Turn) => Promise<Decision>} The whole chain.
   */
  throughDecide = (middleware: readonly Middleware[], last: (turn: Turn) => Promise<Decision>): ((turn: Turn) => Promise<Decision>) =>
    chain(
      middleware.flatMap(({ decide }) => (decide && [decide]) ?? []),
      last,
    ),
  /**
   * Runs an action through each middleware's `act`, outermost first, then the surface.
   * @param {Middleware[]} middleware - The middleware, outermost first.
   * @param {Turn} turn - The turn the action was chosen on.
   * @param {(action: Action) => Promise<Performed>} last - The surface.
   * @returns {(action: Action) => Promise<Performed>} The whole chain.
   */
  throughAct = (middleware: readonly Middleware[], turn: Turn, last: (action: Action) => Promise<Performed>): ((action: Action) => Promise<Performed>) =>
    chain<Action, Performed>(
      middleware.flatMap(({ act }) => (act && [async (action: Action, onward: (action: Action) => Promise<Performed>): Promise<Performed> => {
        const performed = await act(action, turn, onward);
        return performed;
      }]) ?? []),
      last,
    ),
  /**
   * Asks the backup for a stuck director's turn, keeping the first stuck decision when the
   * backup is stuck too: it says why the director that was asked first gave up.
   * @param {Director} backup - The backup director.
   * @param {Turn} turn - The turn.
   * @param {Decision} stuck - The first director's stuck decision.
   * @returns {Promise<Decision>} The backup's decision, or the first stuck one.
   */
  rescue = async (backup: Director, turn: Turn, stuck: Decision): Promise<Decision> => {
    const decision = await backup.decide(turn);
    if (decision.kind === "stuck") {
      return stuck;
    }
    return decision;
  },
  /**
   * Hands the turn to a backup director when the first is stuck, unsure or going round in circles.
   * @param {Director} backup - The director to ask instead (a writer behind a cheap judge).
   * @param {{ below?: number }} options - `below`: the probability under which a judgment is unsure (default 0.5).
   * @returns {Middleware} The middleware.
   */
  fallback = (backup: Director, options: { below?: number } = {}): Middleware => {
    const below = options.below ?? FALLBACK_BELOW;
    return {
      decide: async (turn, onward) => {
        const decision = await onward(turn),
          unsure = (judgmentOf(decision)?.probability ?? ONE) < below,
          circling = decision.kind === "act" && repeatsLastTwo(turn.history, decision.action);
        if (decision.kind === "stuck") {
          return rescue(backup, turn, decision);
        }
        if (unsure || circling) {
          return backup.decide(turn);
        }
        return decision;
      },
      name: "fallback",
    };
  },
  /**
   * Tries a failed action again, for surfaces that sometimes miss (an animation still running).
   * @param {{ times?: number }} options - `times`: how many more tries after the first (default 2).
   * @returns {Middleware} The middleware.
   */
  retry = (options: { times?: number } = {}): Middleware => {
    const times = options.times ?? RETRY_TIMES;
    return {
      act: async (action, _turn, onward) => {
        const performed = await attempt(action, onward, times);
        return performed;
      },
      name: "retry",
    };
  },
  /**
   * Logs every decision and every action as it happens, for watching a run live.
   * @param {(message: string) => void} log - Where the lines go.
   * @returns {Middleware} The middleware.
   */
  trace = (log: (message: string) => void): Middleware => ({
    act: async (action, _turn, onward) => {
      log(`Doing: ${describeAction(action)}`);
      try {
        return await onward(action);
      } catch (error) {
        log(`Failed: ${firstLine(error)}`);
        throw error;
      }
    },
    decide: async (turn, onward) => {
      const decision = await onward(turn);
      log(describeDecision(decision));
      return decision;
    },
    name: "trace",
  });

export { fallback, retry, throughAct, throughDecide, trace };
