/**
 * What the run's tests share: hand-written fakes for the ports a run talks to (a surface, a
 * judge, a writer), a turn to hand a director, and a store in a folder of its own that is
 * removed when the test finishes.
 */
import type { Action, ActionEvent, Control, Screen } from "#formats/timeline";
import type { Answer, Answers, Judge, Question, Questions, Tool, ToolCall, WriteRequest, Writer } from "#contracts/models";
import type { Decision, Director, Performed, Surface, Turn } from "#contracts/plugins";

/** What a fake screen shows: its controls and where it is. */
interface Shown {
  controls: Control[];
  where: string;
}

interface FakeSurfaceOptions {
  /** The actions it can do; default click, type, scroll and wait. */
  actions?: Action["kind"][];
  /** An error to throw for an action, or null to perform it. */
  fails?: (action: Action) => string | null;
  /** What is on screen, given what has been performed so far. */
  shows: (performed: readonly Action[]) => Shown;
  /** An error for stop to throw, or leave it out for stop to store the footage. */
  stopFails?: string;
  /** Forgets its viewport once stopped, as a phone does when its session ends. */
  forgetsViewport?: boolean;
}

/** A fake surface, and what happened to it. */
interface FakeSurface {
  /** Every call made to it, in order: "open /", "read", "act", "wait 1500", "settle", "stop". */
  calls: string[];
  /** What it did to the screen: every action but a wait. */
  performed: Action[];
  surface: Surface;
}

const STEP_MS = 100,
  FIRST = 0,
  ONE = 1,
  FOOTAGE = new TextEncoder().encode("footage"),
  SETTLE_MS = 50,
  VIEWPORT = { height: 800, width: 1200 },
  ROW_HEIGHT = 40,
  ROW_WIDTH = 200,
  /**
   * A control, placed in a row by its position on the screen.
   * @param {string} role - Its role.
   * @param {string} name - Its name.
   * @param {number} row - Which row it sits in, from 0.
   * @returns {Control} The control.
   */
  control = (role: string, name: string, row = FIRST): Control => ({ name, nth: FIRST, rect: { height: ROW_HEIGHT, left: FIRST, top: row * ROW_HEIGHT, width: ROW_WIDTH }, role }),
  /**
   * A screen as the fake surface reads it: its text lists the controls.
   * @param {Shown} shown - Its controls and where it is.
   * @param {Screen["screenshot"]} screenshot - Its stored screenshot.
   * @returns {Screen} The screen.
   */
  screenOf = (shown: Shown, screenshot: Screen["screenshot"]): Screen => ({
    controls: shown.controls,
    screenshot,
    text: shown.controls.map(({ name, role }) => `- ${role} "${name}"`).join("\n"),
    where: shown.where,
  }),
  /**
   * A fake surface's stop: stores the footage, or fails as told, and marks the surface stopped.
   * @param {FakeSurfaceOptions} options - Whether stop fails.
   * @param {string[]} calls - Where the call is noted.
   * @param {{ stopped: boolean }} clock - The surface's state, marked stopped.
   * @returns {Surface["stop"]} The stop.
   */
  stopping = (options: FakeSurfaceOptions, calls: string[], clock: { stopped: boolean }): Surface["stop"] => async (store) => {
    calls.push("stop");
    clock.stopped = true;
    if (typeof options.stopFails === "string") {
      throw new TypeError(options.stopFails);
    }
    const footage = await store.put("footage.webm", FOOTAGE);
    return footage;
  },
  /**
   * A surface that serves screens from a function, records every action and keeps a clock
   * that moves on with each action.
   * @param {FakeSurfaceOptions} options - What it shows, can do and fails at.
   * @returns {FakeSurface} The surface and its record.
   */
  fakeSurface = (options: FakeSurfaceOptions): FakeSurface => {
    const calls: string[] = [],
      performed: Action[] = [],
      clock = { ms: 0, stopped: false },
      // A wait changes nothing on screen: it only lets the clock run on.
      waitFor = async (ms: number): Promise<Performed> => {
        calls.push(`wait ${String(ms)}`);
        clock.ms += await Promise.resolve(ms);
        return {};
      },
      surface: Surface = {
        act: async (action) => {
          if (action.kind === "wait") {
            return waitFor(action.ms);
          }
          calls.push("act");
          clock.ms += STEP_MS;
          const failure = await Promise.resolve(options.fails?.(action) ?? null);
          if (failure !== null) {
            throw new Error(failure);
          }
          performed.push(action);
          return { pointer: { left: 10, top: 10 }, rect: { height: ROW_HEIGHT, left: 0, top: 0, width: ROW_WIDTH } };
        },
        actions: options.actions ?? ["click", "type", "scroll", "wait"],
        kind: "fake",
        now: () => clock.ms,
        open: async (url) => {
          calls.push(`open ${await Promise.resolve(url)}`);
        },
        read: async (store) => {
          calls.push("read");
          return screenOf(options.shows(performed), await store.put(`screens/${String(calls.length)}.png`, Uint8Array.of(calls.length)));
        },
        settle: async () => {
          calls.push(await Promise.resolve("settle"));
          clock.ms += SETTLE_MS;
        },
        stop: stopping(options, calls, clock),
        get viewport() {
          if (clock.stopped && options.forgetsViewport === true) {
            throw new Error("The phone isn't open: call open() first.");
          }
          return VIEWPORT;
        },
      };
    return { calls, performed, surface };
  },
  /**
   * A judge that answers from a function of the questions, and keeps what it was shown.
   * @param {(questions: Questions) => Record<string, Answer<Question>>} answer - Its answers.
   * @param {Record<string, unknown>[]} shown - Where each state and its questions go.
   * @returns {Judge} The judge.
   */
  fakeJudge = (answer: (questions: Questions) => Record<string, Answer<Question>>, shown: { questions: Questions; state: Record<string, unknown> }[] = []): Judge => ({
    judge: async <Asked extends Questions>(state: Record<string, unknown>, questions: Asked): Promise<Answers<Asked>> => {
      shown.push({ questions, state });
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Each test writes its answers to fit its questions, which TypeScript can't see through the function.
      const answers = await Promise.resolve(answer(questions) as Answers<Asked>);
      return answers;
    },
    model: "fake-judge",
  }),
  /**
   * A writer that answers each tool request with the next call from a list, and keeps the requests.
   * @param {ToolCall[]} replies - The calls to make, in order.
   * @param {WriteRequest[]} requests - Where each request goes.
   * @returns {Writer} The writer.
   */
  fakeWriter = (replies: ToolCall[], requests: (WriteRequest & { tools: Tool[] })[] = []): Writer => ({
    call: async (request) => {
      requests.push(request);
      const reply = await Promise.resolve(replies[requests.length - ONE]);
      if (!reply) {
        throw new Error("The fake writer has no more replies.");
      }
      return reply;
    },
    model: "fake-writer",
    write: async (request: WriteRequest) => {
      const text = await Promise.resolve(request.prompt);
      return text;
    },
  }),
  /**
   * A director that decides with a function of the turn and how many turns came before, and keeps every turn.
   * @param {(turn: Turn, index: number) => Decision} decisions - Its decisions.
   * @param {Turn[]} turns - Where each turn goes.
   * @returns {Director} The director.
   */
  fakeDirector = (decisions: (turn: Turn, index: number) => Decision, turns: Turn[] = []): Director => ({
    decide: async (turn) => {
      turns.push(turn);
      const decision = await Promise.resolve(decisions(turn, turns.length - ONE));
      return decision;
    },
  }),
  /**
   * A turn on a screen of the given controls, everything else plain.
   * @param {Partial<Turn>} overrides - What this test changes.
   * @returns {Turn} The turn.
   */
  turnWith = (overrides: Partial<Turn> = {}): Turn => ({
    actions: ["click", "type", "scroll"],
    goal: "Add a customer called Omar",
    history: [],
    never: [],
    outcome: "Omar is in the customer list",
    screen: { controls: [], screenshot: { path: "s.png", sha256: "0" }, text: "", where: "/customers" },
    uploads: [],
    values: {},
    ...overrides,
  }),
  /**
   * A recorded action, everything but the action itself plain.
   * @param {Action} action - The action.
   * @param {Partial<ActionEvent>} overrides - What this test changes.
   * @returns {ActionEvent} The event.
   */
  eventOf = (action: Action, overrides: Partial<ActionEvent> = {}): ActionEvent => ({
    action,
    before: "s1",
    by: { kind: "judge", model: "fake-judge" },
    end: 0,
    id: "a1",
    kind: "action",
    ok: true,
    start: 0,
    why: "a reason",
    ...overrides,
  });

export { control, eventOf, fakeDirector, fakeJudge, fakeSurface, fakeWriter, turnWith };
export type { FakeSurface, Shown };
