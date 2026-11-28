/**
 * Reading a timeline's events: which are actions, and which of those a film shows. The cut,
 * the look passes, the narration and the guide all pick actions by these rules, so they agree
 * on what is on screen.
 */
import type { Action, ActionEvent, Ms, Target, Timeline, TimelineEvent } from "#formats/timeline";

const FIRST = 0,
  OPENED = 0,
  /**
   * A target as a fingerprint names it: its role, name and place among namesakes, or its point.
   * @param {Target} target - What an action acts on.
   * @returns {string} For example `button "Save"`, or `button "Save" #2` for the third.
   */
  targetKey = (target: Target): string => {
    if ("point" in target) {
      return `(${String(target.point.left)}, ${String(target.point.top)})`;
    }
    const named = `${target.role} ${JSON.stringify(target.name)}`,
      nth = target.nth ?? FIRST;
    if (nth > FIRST) {
      return `${named} #${String(nth)}`;
    }
    return named;
  },
  /**
   * What an action does, for telling whether a script line still talks about it: its kind and
   * what it acts on, never what it types, since a fresh run types fresh values.
   * @param {Action} action - The action.
   * @returns {string} For example `click button "Save"`, `type textbox "Name"` or `press Enter`.
   */
  actionFingerprint = (action: Action): string => {
    if ("target" in action) {
      return `${action.kind} ${targetKey(action.target)}`;
    }
    if (action.kind === "press") {
      return `press ${action.key}`;
    }
    return action.kind;
  },
  /**
   * Whether an event is an action.
   * @param {TimelineEvent} event - Any event.
   * @returns {boolean} True for an action.
   */
  isAction = (event: TimelineEvent): event is ActionEvent => event.kind === "action",
  /**
   * Whether an event is an action a viewer sees: it worked, and it wasn't a wait, which the
   * film cuts since nothing happens on screen.
   * @param {TimelineEvent} event - Any event.
   * @returns {boolean} True for an action the film shows.
   */
  isShown = (event: TimelineEvent): event is ActionEvent => isAction(event) && event.ok && event.action.kind !== "wait",
  /**
   * A timeline's actions, in order.
   * @param {Timeline} timeline - The timeline.
   * @returns {ActionEvent[]} Every action, whether it worked or not.
   */
  actionsOf = (timeline: Timeline): ActionEvent[] => timeline.events.filter((event) => isAction(event)),
  /**
   * The actions a viewer sees, in order: the ones the cut keeps, the look passes draw on, the
   * narration talks about and the guide makes steps of.
   * @param {Timeline} timeline - The timeline.
   * @returns {ActionEvent[]} Its actions that worked, without waits.
   */
  shownActions = (timeline: Timeline): ActionEvent[] => timeline.events.filter((event) => isShown(event)),
  /**
   * What each action of a timeline does, by its id: what a script line's `for` is checked against.
   * @param {Timeline} timeline - The timeline.
   * @returns {Map<string, string>} Each action's fingerprint, by id.
   */
  actionFingerprints = (timeline: Timeline): Map<string, string> =>
    new Map(actionsOf(timeline).map((event) => [event.id, actionFingerprint(event.action)])),
  /**
   * When the first screen was ready to watch: loaded and done animating in. Footage before it
   * shows a page still appearing. A timeline that doesn't say was ready as it opened.
   * @param {Timeline} timeline - The timeline.
   * @returns {Ms} The moment, on the timeline's clock.
   */
  readyAt = (timeline: Timeline): Ms => {
    const opened = timeline.events.find((event) => event.kind === "open");
    if (opened?.kind !== "open") {
      return OPENED;
    }
    return opened.ready ?? OPENED;
  };

export { actionFingerprint, actionFingerprints, actionsOf, isAction, isShown, readyAt, shownActions };
