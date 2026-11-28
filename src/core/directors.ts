/**
 * Directors choose what to do next on a goal step. A judge director picks from the controls
 * on screen (cheap enough for every turn); a writer director calls tools like a person at
 * the keyboard; a replay director plays a saved timeline back with no model at all.
 */
import type { Action, ActionEvent, Control, Judgment, Point, Screen, Target, Timeline } from "#formats/timeline";
import type { Decision, Director, Turn } from "#contracts/plugins";
import { controlAt, describeAction } from "#core/actions";
import type { Judge } from "#contracts/models";
import { centre } from "#core/geometry";

/** A target named by role and name. */
type Named = Exclude<Target, { point: Point }>;

/** An action with a target to aim. */
type Aimable = Extract<Action, { target: Target }>;

/** A value the recorded run typed, and the one of the same name this run made. */
type Swap = readonly [string, string];

const FIRST = 0,
  NEW = 1,
  NO_MODEL: Decision = {
    kind: "stuck",
    reason: "This scenario has a goal step, which needs a model: set director in quentin.config.ts.",
  },
  OLD = 0,
  ONE = 1,
  /**
   * A recorded action as a replay decision, its author's line kept.
   * @param {ActionEvent} event - The recorded action.
   * @param {Action} action - The action to play: the recorded one, aimed at where its control is now.
   * @param {{ judgment?: Judgment }} extra - The judge's check, when one was made.
   * @returns {Decision} The decision.
   */
  again = (event: ActionEvent, action: Action, extra: { judgment?: Judgment } = {}): Decision => ({
    ...(typeof event.say === "string" && { say: event.say }),
    ...extra,
    action,
    by: { kind: "replay" },
    kind: "act",
    why: event.why,
  }),
  /**
   * Why a replay can't go on: the signal that the app changed and needs driving again.
   * @param {ActionEvent} event - The recorded action whose target is gone.
   * @param {Turn} turn - The turn: the screen now.
   * @param {Timeline} timeline - The saved timeline.
   * @returns {Decision} A stuck decision.
   */
  changed = (event: ActionEvent, turn: Turn, timeline: Timeline): Decision => ({
    kind: "stuck",
    reason: `The app changed: can't ${describeAction(event.action)} at ${turn.screen.where}. Record "${timeline.id}" again to drive it afresh.`,
  }),
  /**
   * Asks the judge whether a recorded action can still be done on this screen.
   * @param {ActionEvent} event - The recorded action.
   * @param {Turn} turn - The turn: the screen now.
   * @param {Judge | undefined} judge - The judge, when there is one.
   * @returns {Promise<Judgment | null>} Its answer, or null with no judge or nothing to look for.
   */
  check = async (event: ActionEvent | null, turn: Turn, judge?: Judge): Promise<Judgment | null> => {
    if (!judge || !event || !("target" in event.action)) {
      return null;
    }
    const question = `Can someone ${describeAction(event.action)} on this screen?`,
      { here } = await judge.judge({ screen: turn.screen.text, where: turn.screen.where }, { here: { ask: question, type: "boolean" } });
    return { answer: here.value, model: judge.model, probability: here.probability, question };
  },
  /**
   * Whether a control named by role and name is on the screen now.
   * @param {Named} target - The recorded target.
   * @param {Screen} now - The screen now.
   * @returns {boolean} True when it is there.
   */
  namedHere = (target: Named, now: Screen): boolean =>
    now.controls.some(({ name, nth, role }) => role === target.role && name === target.name && nth === (target.nth ?? FIRST)),
  /**
   * The recorded action to play on this turn: the next of the stretch the replay is in. The
   * turn's history says where that is (how many scripted steps came, and how many actions the
   * replay played since the last), so one director serves every goal step of a scenario.
   * @param {Turn} turn - The turn.
   * @param {ActionEvent[][]} stretches - What there is to play, between scripted steps.
   * @returns {ActionEvent | null} The action, or null when this goal step's actions are all played.
   */
  nextOf = (turn: Turn, stretches: readonly (readonly ActionEvent[])[]): ActionEvent | null => {
    const scripted = turn.history.filter(({ by }) => by.kind === "script").length,
      since = turn.history.slice(turn.history.findLastIndex(({ by }) => by.kind === "script") + ONE),
      position = since.filter(({ by }) => by.kind === "replay").length;
    return stretches[scripted]?.[position] ?? null;
  },
  /**
   * The director for a config with no model: scripted steps never reach a director, a goal step can't run.
   * @returns {Director} A director that says stuck, naming the setting to add.
   */
  noModel = (): Director => ({
    decide: async () => {
      // Nothing to wait for, but decide is async: most directors ask a model.
      await Promise.resolve();
      return NO_MODEL;
    },
  }),
  /**
   * The recorded actions to play back, in stretches: the actions between one scripted step and
   * the next. Scripted ones are left out (the recorder performs those itself), and so are
   * failed ones, which weren't part of the way through. A stretch may be empty: a goal step
   * that found its outcome already on screen took no actions.
   * @param {Timeline} timeline - The saved timeline.
   * @returns {ActionEvent[][]} The actions before the first scripted step, then after each one.
   */
  recordingOf = (timeline: Timeline): ActionEvent[][] => {
    const stretches: ActionEvent[][] = [[]];
    for (const event of timeline.events) {
      if (event.kind === "action" && event.by.kind === "script") {
        stretches.push([]);
      } else if (event.kind === "action" && event.ok) {
        stretches.at(-ONE)?.push(event);
      }
    }
    return stretches;
  },
  /**
   * Whether two controls are the same one: same role, name and place among its namesakes.
   * @param {Control} left - One control.
   * @param {Control} right - The other.
   * @returns {boolean} True when they are the same.
   */
  sameControl = (left: Control, right: Control): boolean => left.role === right.role && left.name === right.name && left.nth === right.nth,
  /**
   * A recorded action by position, aimed at the control that was under it when recorded: as it
   * was when that control is still there, at its new centre when it moved, and never at
   * whatever sits at the old point now.
   * @param {Aimable} action - The recorded action.
   * @param {Point} point - Where it landed then.
   * @param {{ now: Screen; recorded: Screen | null }} screens - The screen now, and the one it was recorded on.
   * @returns {Action | null} The action to play, or null when its control is gone.
   */
  pointed = (action: Aimable, point: Point, screens: { now: Screen; recorded: Screen | null }): Action | null => {
    const was = (screens.recorded && controlAt(screens.recorded.controls, point)) ?? null,
      under = controlAt(screens.now.controls, point),
      moved = (was && screens.now.controls.find((control) => sameControl(control, was))) ?? null;
    if (!was || (under && sameControl(under, was))) {
      return action;
    }
    if (!moved) {
      return null;
    }
    return { ...action, target: { point: centre(moved.rect) } };
  },
  /**
   * A recorded action aimed at where its control is now, or null when its control is gone.
   * @param {Action} action - The recorded action.
   * @param {Screen} now - The screen now.
   * @param {Screen | undefined} then - The screen it was recorded on.
   * @returns {Action | null} The action to play.
   */
  aimed = (action: Action, now: Screen, then?: Screen): Action | null => {
    if (!("target" in action)) {
      return action;
    }
    if ("point" in action.target) {
      return pointed(action, action.target.point, { now, recorded: then ?? null });
    }
    if (namedHere(action.target, now)) {
      return action;
    }
    return null;
  },
  /**
   * Plays a recorded action aimed at where its control is now, or says the app has changed.
   * @param {ActionEvent} event - The recorded action.
   * @param {Turn} turn - The turn: the screen now.
   * @param {Timeline} timeline - The saved timeline.
   * @returns {Decision} The action again, or stuck.
   */
  onScreen = (event: ActionEvent, turn: Turn, timeline: Timeline): Decision => {
    const found = aimed(event.action, turn.screen, timeline.screens[event.before]);
    if (found) {
      return again(event, found);
    }
    return changed(event, turn, timeline);
  },
  /**
   * Plays one recorded action if its target is still there, or says the app has changed.
   * @param {ActionEvent} event - The recorded action.
   * @param {Turn} turn - The turn: the screen now.
   * @param {{ judgment: Judgment | null; timeline: Timeline }} context - The judge's check (null without a judge) and the saved timeline.
   * @returns {Decision} The action again, or stuck.
   */
  replayed = (event: ActionEvent, turn: Turn, context: { judgment: Judgment | null; timeline: Timeline }): Decision => {
    const { action } = event,
      { judgment, timeline } = context;
    if (!("target" in action)) {
      return again(event, action);
    }
    if (!judgment) {
      return onScreen(event, turn, timeline);
    }
    if (judgment.answer === true) {
      return again(event, action, { judgment });
    }
    return changed(event, turn, timeline);
  },
  /**
   * Text with every recorded value swapped for this run's, in one pass: a new value is never
   * swapped again, even when it holds another old one.
   * @param {string} text - Typed text or a target's name.
   * @param {Swap[]} swaps - The swaps, longest first.
   * @returns {string} The text this run should use.
   */
  swapped = (text: string, swaps: readonly Swap[]): string => {
    const [first, ...rest] = swaps;
    if (!first) {
      return text;
    }
    return text
      .split(first[OLD])
      .map((piece) => swapped(piece, rest))
      .join(first[NEW]);
  },
  /**
   * A target with this run's values in its name: a row named for the customer the run made.
   * @param {Target} target - The recorded target.
   * @param {Swap[]} swaps - The swaps.
   * @returns {Target} The target to look for now.
   */
  reboundTarget = (target: Target, swaps: readonly Swap[]): Target => {
    if ("point" in target) {
      return target;
    }
    return { ...target, name: swapped(target.name, swaps) };
  },
  /**
   * A recorded action with this run's values: in what it types and in what it acts on.
   * @param {Action} action - The recorded action.
   * @param {Swap[]} swaps - The swaps.
   * @returns {Action} The action to play.
   */
  rebound = (action: Action, swaps: readonly Swap[]): Action => {
    if (action.kind === "type") {
      return { ...action, target: reboundTarget(action.target, swaps), text: swapped(action.text, swaps) };
    }
    if ("target" in action) {
      return { ...action, target: reboundTarget(action.target, swaps) };
    }
    if (action.kind === "wait" && action.until) {
      return { ...action, until: { ...action.until, name: swapped(action.until.name, swaps) } };
    }
    return action;
  },
  /**
   * The values to swap on this run: each the recorded run typed whose name this run made
   * differently, longest first, so a value inside another never splits it.
   * @param {Record<string, string>} then - The recorded run's values.
   * @param {Record<string, string>} now - This run's values, from `scenario.before()`.
   * @returns {Swap[]} The swaps.
   */
  swapsOf = (then: Readonly<Record<string, string>>, now: Readonly<Record<string, string>>): Swap[] =>
    Object.entries(then)
      .flatMap(([name, old]): Swap[] => {
        const fresh = now[name];
        if (typeof fresh !== "string" || old === "" || fresh === old) {
          return [];
        }
        return [[old, fresh]];
      })
      .toSorted((left, right) => right[OLD].length - left[OLD].length),
  /**
   * A director that plays a saved timeline's actions back in order, checking each target is
   * still on screen: by role and name, or with the judge when given. A value the recorded run
   * typed is swapped for the one of the same name this run made.
   * @param {Timeline} timeline - The saved timeline.
   * @param {{ judge?: Judge }} options - `judge`: checks targets by meaning rather than exact role and name.
   * @returns {Director} The director.
   */
  replayDirector = (timeline: Timeline, options: { judge?: Judge } = {}): Director => {
    const stretches = recordingOf(timeline);
    return {
      decide: async (turn) => {
        const recorded = nextOf(turn, stretches),
          event = recorded && { ...recorded, action: rebound(recorded.action, swapsOf(timeline.values ?? {}, turn.values)) },
          judgment = await check(event, turn, options.judge);
        if (!event) {
          return { evidence: `Played back the recorded actions of "${timeline.id}".`, kind: "done" };
        }
        return replayed(event, turn, { judgment, timeline });
      },
    };
  };

export { noModel, replayDirector };
export { judgeDirector } from "#core/judge-director";
export { writerDirector } from "#core/writer-director";
