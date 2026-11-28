/**
 * What the recorder writes down, and what it keeps out: an action as the timeline keeps it
 * (the one the surface performed, with how it went, secrets hidden), where a run starts and its steps.
 */
import type { Action, ActionEvent, Timeline } from "#formats/timeline";
import type { Decision, Performed, Surface } from "#contracts/plugins";
import type { Scenario, ScenarioStep } from "#formats/scenario";
import { hidden, hiddenAction } from "#core/secrets";
import type { Secrets } from "#core/secrets";
import { firstLine } from "#core/errors";

/** What a chosen action was, and where: the screen it was chosen on. */
interface Chosen {
  before: string;
  decision: Extract<Decision, { kind: "act" }>;
}

/** A chosen action once performed: the action that reached the surface, and when. */
interface Done extends Chosen {
  action: Action;
  end: number;
  id: string;
  start: number;
}

type Settled<Value> = { error: unknown; ok: false } | { ok: true; value: Value };

const NONE = 0,
  /**
   * When an action starts on the timeline: when the surface says it acted, else when it was asked.
   * @param {Done} done - The action and when it was asked for.
   * @param {Settled<Performed>} outcome - How it went.
   * @returns {number} The start.
   */
  actedAt = (done: Done, outcome: Settled<Performed>): number => {
    if (outcome.ok && typeof outcome.value.at === "number") {
      return outcome.value.at;
    }
    return done.start;
  },
  /**
   * The values a replay may swap, as the timeline keeps them: none that is empty (it would
   * match everywhere) or holds a secret, which no timeline may keep.
   * @param {Record<string, string>} values - The run's values.
   * @param {Secrets} secrets - The run's secret values.
   * @returns {Pick<Timeline, "values">} The values to keep; nothing when none are left.
   */
  keptValues = (values: Record<string, string>, secrets: Secrets): Pick<Timeline, "values"> => {
    const kept = Object.entries(values).filter(([, value]) => value !== "" && hidden(value, secrets) === value);
    if (kept.length === NONE) {
      return {};
    }
    return { values: Object.fromEntries(kept) };
  },
  /**
   * Where an action happened, without when: the time is the event's start.
   * @param {Performed} performed - What the surface reported.
   * @returns {Performed} The pointer and rect it reported.
   */
  placement = ({ at: _at, ...where }: Performed): Performed => where,
  /**
   * An action as the timeline keeps it: the one that reached the surface (a middleware may have
   * swapped it), with how it went, and with every secret hidden.
   * @param {Done} done - The decision, the action performed, its id and its times.
   * @param {Settled<Performed>} outcome - How it went.
   * @param {Secrets} secrets - The secret values, each with its name.
   * @returns {ActionEvent} The event.
   */
  actionEvent = (done: Done, outcome: Settled<Performed>, secrets: Secrets): ActionEvent => {
    const { decision } = done,
      { judgment, say } = decision,
      hide = (text: string): string => hidden(text, secrets);
    return {
      ...(judgment && { judgment: { ...judgment, answer: (typeof judgment.answer === "string" && hide(judgment.answer)) || judgment.answer } }),
      ...(typeof say === "string" && { say: hide(say) }),
      ...(outcome.ok && placement(outcome.value)),
      ...(!outcome.ok && { error: hide(firstLine(outcome.error)) }),
      action: hiddenAction(done.action, secrets),
      before: done.before,
      by: decision.by,
      end: done.end,
      id: done.id,
      kind: "action",
      ok: outcome.ok,
      start: actedAt(done, outcome),
      why: hide(decision.why),
    };
  },
  /**
   * Waits for some work and says how it went, so cleanup can run whatever happened.
   * @param {Promise<Value>} work - The work.
   * @returns {Promise<Settled<Value>>} Its value, or what it threw.
   */
  settled = async <Value>(work: Promise<Value>): Promise<Settled<Value>> => {
    try {
      return { ok: true, value: await work };
    } catch (error) {
      return { error, ok: false };
    }
  },
  /**
   * Where the scenario starts, given what `before` made.
   * @param {Scenario} scenario - The scenario.
   * @param {Record<string, string>} values - Its values, with what `before` made over them.
   * @returns {string} The URL or screen to open.
   */
  startOf = (scenario: Scenario, values: Record<string, string>): string => {
    if (typeof scenario.start === "string") {
      return scenario.start;
    }
    const url = scenario.start(values);
    if (url.trim() === "") {
      throw new Error(`Scenario "${scenario.id}": start returned no URL. Check what before() makes.`);
    }
    return url;
  },
  /**
   * The scenario's steps; with none, one goal step for the whole scenario.
   * @param {Scenario} scenario - The scenario.
   * @returns {ScenarioStep[]} The steps.
   */
  stepsOf = (scenario: Scenario): readonly ScenarioStep[] => {
    if (scenario.steps && scenario.steps.length > NONE) {
      return scenario.steps;
    }
    return [{ goal: scenario.goal, outcome: scenario.outcome }];
  },
  /**
   * Refuses a scenario with a scripted step the surface can't do, before anything runs: found
   * mid-run, it would fail after `before` had already changed the app.
   * @param {Scenario} scenario - The scenario.
   * @param {Pick<Surface, "actions" | "kind">} surface - The surface it will be recorded on.
   * @returns {void} Nothing; it throws to refuse.
   */
  refuseUnplayable = (scenario: Scenario, surface: Pick<Surface, "actions" | "kind">): void => {
    const unplayable = stepsOf(scenario).find((step) => "do" in step && !surface.actions.includes(step.do.kind));
    if (unplayable && "do" in unplayable) {
      throw new Error(`Scenario "${scenario.id}": the step "${unplayable.why}" does "${unplayable.do.kind}", which the ${surface.kind} surface can't do. It does: ${surface.actions.join(", ")}.`);
    }
  },
  /**
   * Why a director stopped, or null when it says done. A stuck director that gave no reason is
   * still stuck: the run must not count as reached.
   * @param {Exclude<Decision, { kind: "act" }>} decision - Done or stuck.
   * @returns {string | null} The reason, or null for done.
   */
  stuckReason = (decision: Exclude<Decision, { kind: "act" }>): string | null => {
    if (decision.kind === "done") {
      return null;
    }
    if (decision.reason.trim() === "") {
      return "The director stopped without saying why.";
    }
    return decision.reason;
  };

export { actionEvent, keptValues, refuseUnplayable, settled, startOf, stepsOf, stuckReason };
export type { Chosen };
// The recorder reaches the secrets through here: what it keeps out is part of what it writes down.
export { actFilled, hidden, hiddenAction, hiddenScreen, offered, openHidden, secretsOf, shownUrl } from "#core/secrets";
export type { Secrets } from "#core/secrets";
