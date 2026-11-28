/**
 * Actions in plain words, and the checks on them that the recorder, the middleware and the
 * directors share: so "the same action", "the control under a point" and "never-listed"
 * mean one thing everywhere.
 */
import type { Action, ActionEvent, Control, Point, Rect, Target } from "#formats/timeline";
import type { Matching, StepAction } from "#formats/scenario";
import type { Turn } from "#contracts/plugins";
import { stableJson } from "#core/hash";

// Keys that press whatever has focus.
const ACTIVATION_KEYS = new Set([" ", "enter", "return", "space", "spacebar"]),
  FIRST = 0,
  LAST = -1,
  LAST_TWO = -2,
  NOT_FOUND = -1,
  ONE = 1,
  /* A value named in typed text, `{{phone}}`, as a secret is too. */
  PLACEHOLDER = /\{\{(?<name>[^{}]+)\}\}/gu,
  /**
   * Whether a key presses whatever has focus: Enter or Space, with or without modifiers.
   * @param {string} key - The key's name, such as "Enter" or "Shift+Space".
   * @returns {boolean} True for an activation key.
   */
  activates = (key: string): boolean => ACTIVATION_KEYS.has((key.split("+").at(LAST) ?? key).toLowerCase()),
  /**
   * Whether a point falls inside a box, edges included.
   * @param {Rect} rect - The box.
   * @param {Point} point - The point.
   * @returns {boolean} True when it is inside.
   */
  contains = (rect: Rect, point: Point): boolean =>
    point.left >= rect.left && point.left <= rect.left + rect.width && point.top >= rect.top && point.top <= rect.top + rect.height,
  /**
   * Every control under a point: a row and the buttons inside it all count.
   * @param {Control[]} controls - The screen's controls.
   * @param {Point} point - Where the action lands.
   * @returns {Control[]} The controls there, in reading order.
   */
  controlsAt = (controls: readonly Control[], point: Point): Control[] => controls.filter(({ rect }) => contains(rect, point)),
  /**
   * The control under a point, for targets a surface gave by position: the smallest one there,
   * since a row comes before the buttons inside it in reading order but the tap lands on a button.
   * @param {Control[]} controls - The screen's controls.
   * @param {Point} point - Where the action lands.
   * @returns {Control | null} The control there, or null.
   */
  controlAt = (controls: readonly Control[], point: Point): Control | null =>
    controlsAt(controls, point)
      .toSorted((left, right) => left.rect.width * left.rect.height - right.rect.width * right.rect.height)
      .at(FIRST) ?? null,
  /**
   * A target in plain words: its role and name, or the point it sits at.
   * @param {Target} target - What an action acts on.
   * @returns {string} For example `button "Save"`.
   */
  describeTarget = (target: Target): string => {
    if ("point" in target) {
      return `the point (${String(target.point.left)}, ${String(target.point.top)})`;
    }
    const nth = target.nth ?? FIRST;
    if (nth > FIRST) {
      return `${target.role} "${target.name}" (number ${String(nth + ONE)})`;
    }
    return `${target.role} "${target.name}"`;
  },
  /**
   * A wait in plain words.
   * @param {Extract<Action, { kind: "wait" }>} wait - The wait.
   * @returns {string} For example `wait 500ms`, or `wait up to 60000ms for button "Review"`.
   */
  describeWait = (wait: Extract<Action, { kind: "wait" }>): string => {
    if (wait.until) {
      return `wait up to ${String(wait.ms)}ms for ${describeTarget(wait.until)}`;
    }
    return `wait ${String(wait.ms)}ms`;
  },
  /**
   * An action in plain words, as a log, a prompt or a judge's option reads it.
   * @param {Action} action - The action.
   * @returns {string} For example `type "Omar" into textbox "Name"`.
   */
  describeAction = (action: Action): string => {
    switch (action.kind) {
      case "click": {
        return `click ${describeTarget(action.target)}`;
      }
      case "point": {
        return `point at ${describeTarget(action.target)}`;
      }
      case "press": {
        return `press ${action.key}`;
      }
      case "scroll": {
        return `scroll by ${String(action.pixels)} pixels`;
      }
      case "type": {
        return `type "${action.text}" into ${describeTarget(action.target)}`;
      }
      case "upload": {
        return `upload ${action.file} to ${describeTarget(action.target)}`;
      }
      case "wait": {
        return describeWait(action);
      }
      default: {
        return action satisfies never;
      }
    }
  },
  /**
   * An action already taken, in plain words, with how it went: what a director reads of the history.
   * @param {ActionEvent} event - The action.
   * @returns {string} One line.
   */
  describeStep = (event: ActionEvent): string => {
    if (event.ok) {
      return describeAction(event.action);
    }
    return `${describeAction(event.action)} (failed: ${event.error ?? "no reason given"})`;
  },
  /**
   * Whether a step's target is a pattern.
   * @param {Matching | Target} target - The target as the step wrote it.
   * @returns {boolean} True for a pattern.
   */
  isMatching = (target: Matching | Target): target is Matching => "name" in target && target.name instanceof RegExp,
  /**
   * Whether a step's action names no pattern, so it is an action as written.
   * @param {StepAction} action - The action as the step wrote it.
   * @returns {boolean} True when it has no target, or a target that isn't a pattern.
   */
  isPlain = (action: StepAction): action is Action => !("target" in action) || !isMatching(action.target),
  /**
   * A step's target as the screen names it: a pattern becomes the name of the `nth` control of
   * its role that matches. When none does, the pattern stands as the name, so the action fails
   * saying what it looked for.
   * @param {Matching | Target} target - The target as the step wrote it.
   * @param {Control[]} controls - The screen the step is about to act on.
   * @returns {Target} The target by its name on screen.
   */
  matchedTarget = (target: Matching | Target, controls: readonly Control[]): Target => {
    if (!isMatching(target)) {
      return target;
    }
    const { name, nth = FIRST, role } = target,
      found = controls.filter((control) => control.role === role && control.name.search(name) !== NOT_FOUND).at(nth);
    if (!found) {
      return { name: String(name), role };
    }
    if (found.nth > FIRST) {
      return { name: found.name, nth: found.nth, role };
    }
    return { name: found.name, role };
  },
  /**
   * Whether a control's name is on a scenario's never-list.
   * @param {string} name - The control's name.
   * @param {RegExp[]} never - The never-list.
   * @returns {boolean} True when any pattern matches.
   */
  // `search` ignores a global pattern's lastIndex, so the same name always gives the same answer.
  onNeverList = (name: string, never: readonly RegExp[]): boolean => never.some((pattern) => name.search(pattern) !== NOT_FOUND),
  /**
   * An action with its target, pattern or not, named as the screen names it.
   * @param {StepAction} action - The action as the step wrote it.
   * @param {Control[]} controls - The screen the step is about to act on.
   * @returns {Action} The action.
   */
  retargeted = (action: StepAction, controls: readonly Control[]): Action => {
    switch (action.kind) {
      case "click":
      case "point": {
        return { kind: action.kind, target: matchedTarget(action.target, controls) };
      }
      case "type":
      case "upload": {
        return { ...action, target: matchedTarget(action.target, controls) };
      }
      case "press":
      case "scroll":
      case "wait": {
        return action;
      }
      default: {
        return action satisfies never;
      }
    }
  },
  /**
   * A scripted step's action as the surface does it, with any pattern matched on the screen. An
   * action with no pattern is the very same action, which a middleware may compare by identity.
   * @param {StepAction} action - The action as the step wrote it.
   * @param {Control[]} controls - The screen the step is about to act on.
   * @returns {Action} The action.
   */
  matchedAction = (action: StepAction, controls: readonly Control[]): Action => {
    if (isPlain(action)) {
      return action;
    }
    return retargeted(action, controls);
  },
  /**
   * Whether two actions do the same thing to the same target.
   * @param {Action} left - One action.
   * @param {Action} right - The other.
   * @returns {boolean} True when they are the same.
   */
  sameAction = (left: Action, right: Action): boolean => stableJson(left) === stableJson(right),
  /**
   * Whether an action would be the third of the same in a row.
   * @param {ActionEvent[]} history - What was done so far.
   * @param {Action} action - The action about to be done.
   * @returns {boolean} True when the last two actions were this one.
   */
  repeatsLastTwo = (history: readonly ActionEvent[], action: Action): boolean => {
    const [before, last] = history.slice(LAST_TWO);
    if (!before || !last) {
      return false;
    }
    return sameAction(before.action, action) && sameAction(last.action, action);
  },
  /**
   * The name of what an action acts on, read from the screen when it is given by position.
   * @param {Action} action - The action.
   * @param {Control[]} controls - The screen the action was chosen on.
   * @returns {string | null} The control's name, or null when the action has no named target.
   */
  targetName = (action: Action, controls: readonly Control[]): string | null => {
    if (!("target" in action)) {
      return null;
    }
    if ("point" in action.target) {
      return controlAt(controls, action.target.point)?.name ?? null;
    }
    return action.target.name;
  },
  /**
   * The names of every control an action could touch: its named target, or every control under its point.
   * @param {Action} action - The action.
   * @param {Control[]} controls - The screen the action was chosen on.
   * @returns {string[]} The names; none for an action with no target.
   */
  touchedNames = (action: Action, controls: readonly Control[]): string[] => {
    if (!("target" in action)) {
      return [];
    }
    if ("point" in action.target) {
      return controlsAt(controls, action.target.point).map(({ name }) => name);
    }
    return [action.target.name];
  },
  /**
   * Throws when an action would touch a never-listed control: by naming it, by landing on it,
   * or by pressing Enter or Space while it has focus.
   * @param {Action} action - The action about to be performed.
   * @param {Turn} turn - The turn it was chosen on: its screen and never-list.
   * @returns {void} Nothing; it throws to refuse.
   */
  refuseNeverListed = (action: Action, turn: Turn): void => {
    const name = touchedNames(action, turn.screen.controls).find((touched) => onNeverList(touched, turn.never)),
      focused = turn.screen.focused ?? null;
    if (typeof name === "string") {
      throw new TypeError(`Refused: "${name}" is on the scenario's never-list.`);
    }
    if (action.kind === "press" && activates(action.key) && focused && onNeverList(focused.name, turn.never)) {
      throw new Error(`Refused: pressing ${action.key} would press ${focused.role} "${focused.name}", which has focus and is on the scenario's never-list.`);
    }
  },
  /**
   * A scripted step's typing with each `{{name}}` filled from the run's values, so a step
   * can type what `before()` made this run (a phone no customer holds). Secrets are left out:
   * they stay `{{name}}` until the surface types them.
   * @param {Action} action - The action.
   * @param {Record<string, string>} values - The values to fill in, by name; never secrets.
   * @returns {Action} The action; any other kind, or typing with no value named, as it was.
   */
  typedValues = (action: Action, values: Record<string, string>): Action => {
    if (action.kind !== "type") {
      return action;
    }
    const text = action.text.replaceAll(PLACEHOLDER, (whole: string, name: string) => {
      if (!Object.hasOwn(values, name)) {
        return whole;
      }
      return values[name] ?? whole;
    });
    if (text === action.text) {
      return action;
    }
    return { ...action, text };
  };

export { controlAt, describeAction, describeStep, describeTarget, matchedAction, onNeverList, refuseNeverListed, repeatsLastTwo, sameAction, targetName, typedValues };
