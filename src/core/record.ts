/**
 * The recorder: drives a scenario through a surface and writes down what happened as a
 * Timeline. Scripted steps are performed as written; goal steps ask a director, turn by
 * turn. Every turn reads the screen first, so each action records the screen it was chosen
 * on. A run that goes wrong still returns its timeline, saying why; only a broken surface,
 * model or setup throws.
 */
import type { Action, DecidedBy, Screen, Timeline, TimelineEvent } from "#formats/timeline";
import type { Chosen, Secrets } from "#core/record-event";
import type { Decision, Director, Middleware, Performed, Store, Surface, Turn } from "#contracts/plugins";
import type { GoalStep, Scenario, ScenarioStep, ScriptedStep } from "#formats/scenario";
import { actFilled, actionEvent, hidden, hiddenAction, hiddenScreen, keptValues, offered, openHidden, refuseUnplayable, secretsOf, settled, shownUrl, startOf, stepsOf, stuckReason } from "#core/record-event";
import { describeAction, matchedAction, refuseNeverListed, repeatsLastTwo, typedValues } from "#core/actions";
import { throughAct, throughDecide } from "#core/middleware";
import type { Judge } from "#contracts/models";
import { TIMELINE_VERSION } from "#formats/timeline";
import { firstLine } from "#core/errors";
import { isAction } from "#formats/events";
import { setTimeout as pause } from "node:timers/promises";

interface RecordOptions {
  /** Drives goal steps. */
  director: Director;
  /** Checks the outcome once the run ends. */
  judge?: Judge;
  log: (message: string) => void;
  /** Applied in order, outermost first. */
  middleware?: Middleware[];
  /** ISO time, passed in so a recording says when it was made without reading the clock. */
  recordedAt: string;
  scenario: Scenario;
  /** More names of secret values, on top of the scenario's own `secrets`. */
  secrets?: readonly string[];
  store: Store;
  surface: Surface;
}

/** A run in progress: what it has recorded so far, and the chain its decisions go through. */
interface Run {
  decide: (turn: Turn) => Promise<Decision>;
  events: TimelineEvent[];
  options: RecordOptions;
  screens: Record<string, Screen>;
  /** The secret values to keep out of the record, each with the name that stands in for it. */
  secrets: Secrets;
  /** The files an upload may choose, read from the surface once it is open. */
  uploads: readonly string[];
  values: Record<string, string>;
}

/** What driving the scenario produced, before the footage is stored. */
type Driven = Pick<Timeline, "end" | "events" | "result" | "screens" | "surface" | "values">;

const DECIMALS = 2,
  FIRST = 0,
  MAX_ACTIONS = 50,
  ONE = 1,
  // The surface's clock starts when it opens, so the open event is at its zero.
  OPENED_AT = 0,
  SCRIPT: DecidedBy = { kind: "script" },
  // The judge must be this sure the outcome is missing before a run counts as failed.
  SURE_NOT_REACHED = 0.8,
  // How long the footage holds on the end state after the run: long enough for a closing line.
  TAIL_MS = 1500,
  /**
   * Opens the surface where the scenario starts: the open event. The surface gets the whole
   * URL; the log and the timeline get it without its query or fragment, where a sign-in link
   * carries its token. Waits for the first screen to settle, since footage of a page still
   * loading or fading in is never shown. Then reads which files an upload may choose.
   * @param {Run} run - The run.
   * @returns {Promise<void>} Resolves once open.
   */
  open = async (run: Run): Promise<void> => {
    const { log, scenario, surface } = run.options,
      url = startOf(scenario, run.values),
      shown = shownUrl(url, run.secrets);
    log(`Recording "${scenario.id}" from ${shown}`);
    await openHidden(surface, url, run.secrets);
    await surface.settle();
    run.events.push({ kind: "open", ready: surface.now(), start: OPENED_AT, url: shown });
    run.uploads = (await surface.uploads?.()) ?? [];
  },
  /**
   * Performs a chosen action through the middleware and the surface, and records how it went.
   * An action that throws is recorded as failed, with the first line of its error.
   * @param {Run} run - The run.
   * @param {Turn} turn - The turn it was chosen on.
   * @param {Chosen} chosen - The decision and the id of the screen it was made on.
   * @returns {Promise<string | null>} What went wrong, as the log says it, or null when the action worked.
   */
  perform = async (run: Run, turn: Turn, chosen: Chosen): Promise<string | null> => {
    const { surface } = run.options,
      { decision } = chosen,
      start = surface.now(),
      // What reached the end of the chain, which a middleware may have swapped for another action.
      reached: { action: Action } = { action: decision.action },
      // The never-list check sits next to the surface, after every middleware, so none can get round it.
      act = throughAct(run.options.middleware ?? [], turn, async (action): Promise<Performed> => {
        reached.action = action;
        refuseNeverListed(action, turn);
        const performed = await actFilled(surface, action, run.secrets);
        await surface.settle();
        return performed;
      }),
      // Hidden going in too: a scripted step may spell a secret out, and no middleware may see it.
      outcome = await settled(act(hiddenAction(decision.action, run.secrets))),
      event = actionEvent({ ...chosen, action: reached.action, end: surface.now(), id: `a${String(turn.history.length + ONE)}`, start }, outcome, run.secrets),
      failure = `Couldn't ${describeAction(event.action)}: ${event.error ?? ""}`;
    run.events.push(event);
    if (outcome.ok) {
      return null;
    }
    run.options.log(failure);
    return failure;
  },
  /**
   * Reads the screen and keeps it under the next id: s1, s2, ...
   * @param {Run} run - The run.
   * @returns {Promise<{ id: string; screen: Screen }>} The screen and its id.
   */
  readScreen = async (run: Run): Promise<{ id: string; screen: Screen }> => {
    const screen = hiddenScreen(await run.options.surface.read(run.options.store), run.secrets),
      id = `s${String(Object.keys(run.screens).length + ONE)}`;
    run.screens[id] = screen;
    return { id, screen };
  },
  /**
   * Asks the judge whether the screen shows the scenario's outcome.
   * @param {Run} run - The run.
   * @param {Judge} judge - The judge.
   * @returns {Promise<Timeline["result"]>} The result, with the judge's answer as its check.
   */
  checked = async (run: Run, judge: Judge): Promise<Timeline["result"]> => {
    const { scenario } = run.options,
      question = `Is this on screen now: ${scenario.outcome}`,
      { screen } = await readScreen(run),
      { outcome } = await judge.judge({ goal: scenario.goal, screen: screen.text, where: screen.where }, { outcome: { ask: question, type: "boolean" } });
    run.options.log(`Outcome check: ${String(outcome.value)} (${outcome.probability.toFixed(DECIMALS)}): ${question}`);
    return {
      check: { answer: outcome.value, model: judge.model, probability: outcome.probability, question },
      reached: outcome.value || outcome.probability < SURE_NOT_REACHED,
    };
  },
  /**
   * What a director (and the middleware) knows on this turn.
   * @param {Run} run - The run.
   * @param {GoalStep} step - The goal being worked towards: the step's, or the scenario's for a scripted step.
   * @param {Screen} screen - The screen just read.
   * @returns {Turn} The turn.
   */
  turnOf = (run: Run, step: GoalStep, screen: Screen): Turn => ({
    actions: run.options.surface.actions,
    goal: step.goal,
    history: run.events.filter((event) => isAction(event)),
    never: run.options.scenario.never ?? [],
    outcome: step.outcome,
    screen,
    uploads: run.uploads,
    values: offered(run.values, run.secrets),
  }),
  /**
   * Asks the director, turn by turn, until it says done or stuck. Stops it at the action cap,
   * or when it picks the same action a third time running.
   * @param {Run} run - The run.
   * @param {GoalStep} step - The goal step.
   * @param {number} taken - How many actions this step has taken so far.
   * @returns {Promise<string | null>} Why it got stuck, or null when done.
   */
  goal = async (run: Run, step: GoalStep, taken: number): Promise<string | null> => {
    if (taken >= MAX_ACTIONS) {
      return `Stopped after ${String(MAX_ACTIONS)} actions without reaching the outcome: ${step.outcome}`;
    }
    const { id, screen } = await readScreen(run),
      turn = turnOf(run, step, screen),
      decision = await run.decide(turn);
    if (decision.kind !== "act") {
      return stuckReason(decision);
    }
    if (repeatsLastTwo(turn.history, decision.action)) {
      return `Stopped: the director chose to ${describeAction(decision.action)} three times running.`;
    }
    await perform(run, turn, { before: id, decision });
    return goal(run, step, taken + ONE);
  },
  /**
   * Performs a scripted step as written. One that fails gets the run stuck: the steps after it
   * were written for the screen it should have led to, and a film of them would show a lie.
   * @param {Run} run - The run.
   * @param {ScriptedStep} step - The step.
   * @returns {Promise<string | null>} Why the run is stuck when the step failed, or null when it worked.
   */
  scripted = async (run: Run, step: ScriptedStep): Promise<string | null> => {
    const { id, screen } = await readScreen(run),
      turn = turnOf(run, run.options.scenario, screen),
      failure = await perform(run, turn, { before: id, decision: { ...(typeof step.say === "string" && { say: step.say }), action: typedValues(matchedAction(step.do, screen.controls), keptValues(run.values, run.secrets).values ?? {}), by: SCRIPT, kind: "act", why: step.why } });
    if (failure === null) {
      return null;
    }
    return `Stopped: the scripted step to ${step.why} failed. ${failure}`;
  },
  /**
   * Runs the steps in order from one index on, stopping at the first that gets stuck.
   * @param {Run} run - The run.
   * @param {ScenarioStep[]} steps - Every step.
   * @param {number} index - The step to run next.
   * @returns {Promise<string | null>} Why a step got stuck, or null when every step finished.
   */
  runSteps = async (run: Run, steps: readonly ScenarioStep[], index: number): Promise<string | null> => {
    const step = steps[index];
    if (!step) {
      return null;
    }
    if ("goal" in step) {
      return (await goal(run, step, FIRST)) ?? (await runSteps(run, steps, index + ONE));
    }
    return (await scripted(run, step)) ?? (await runSteps(run, steps, index + ONE));
  },
  /**
   * Opens the surface, runs the steps, and judges the outcome. A stuck run leaves a note saying why.
   * @param {Run} run - The run.
   * @returns {Promise<Timeline["result"]>} Whether the outcome was reached.
   */
  play = async (run: Run): Promise<Timeline["result"]> => {
    await open(run);
    const stuck = await runSteps(run, stepsOf(run.options.scenario), FIRST),
      { judge, log, surface } = run.options;
    if (stuck !== null) {
      const reason = hidden(stuck, run.secrets);
      log(reason);
      run.events.push({ kind: "note", start: surface.now(), text: reason });
      return { reached: false };
    }
    return (judge && (await checked(run, judge))) ?? { reached: true };
  },
  /**
   * Sets the app up with `before`, plays the scenario, then holds on where it ended for the tail.
   * @param {RecordOptions} options - The recording's options.
   * @returns {Promise<Driven>} What was recorded.
   */
  drive = async (options: RecordOptions): Promise<Driven> => {
    const made = (await options.scenario.before?.()) ?? {},
      values = { ...options.scenario.values, ...made },
      run: Run = {
        decide: throughDecide(options.middleware ?? [], async (turn) => {
          const decision = await options.director.decide(turn);
          return decision;
        }),
        events: [],
        options,
        screens: {},
        secrets: secretsOf([...(options.secrets ?? []), ...(options.scenario.secrets ?? [])], values),
        uploads: [],
        values,
      },
      result = await play(run);
    // Through the surface's own wait when it has one, so its clock sees the tail pass.
    if (options.surface.actions.includes("wait")) {
      await options.surface.act({ kind: "wait", ms: TAIL_MS });
    } else {
      await pause(TAIL_MS);
    }
    // Read before stop: a surface may forget its viewport once stopped (a phone's session ends).
    return {
      end: options.surface.now(),
      events: run.events,
      result,
      screens: run.screens,
      surface: { kind: options.surface.kind, viewport: options.surface.viewport },
      ...keptValues(values, run.secrets),
    };
  },
  /**
   * Records a scenario: sets the app up, drives it, checks the outcome, and always stops the
   * surface and puts the app back, even when something failed. A scripted step the surface
   * can't do is refused first, before the app is touched.
   * @param {RecordOptions} options - The scenario, the surface, the director and the rest.
   * @returns {Promise<Timeline>} The timeline, with the footage.
   */
  record = async (options: RecordOptions): Promise<Timeline> => {
    refuseUnplayable(options.scenario, options.surface);
    const driven = await settled(drive(options)),
      stopped = await settled(options.surface.stop(options.store)),
      cleaned = await settled(options.scenario.after?.() ?? Promise.resolve()),
      errors = [driven, stopped, cleaned].filter((outcome) => !outcome.ok).map((outcome) => outcome.error),
      { scenario } = options;
    // The first error is the one thrown: the run's own over a cleanup's. The rest are logged, not lost.
    for (const error of errors.slice(ONE)) {
      options.log(`Cleaning up failed too: ${firstLine(error)}`);
    }
    if (!driven.ok || !stopped.ok || errors.length > FIRST) {
      throw errors[FIRST];
    }
    return { ...driven.value, footage: stopped.value, goal: scenario.goal, id: scenario.id, outcome: scenario.outcome, recordedAt: options.recordedAt, title: scenario.title, version: TIMELINE_VERSION };
  };

export { record };
export type { RecordOptions };
