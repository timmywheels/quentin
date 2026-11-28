/**
 * What each format promises beyond its types. Each check returns the problems it found,
 * in plain words, so a broken file names what to fix; an empty list means it is sound.
 */
import type { ActionEvent, Timeline, TimelineEvent } from "#formats/timeline";
import type { Clip, Composition, Overlay } from "#formats/composition";
import type { Line, Script } from "#formats/script";
import { actionFingerprints, actionsOf } from "#formats/events";

const NORMAL_RATE = 1,
  /** Every overlay kind a renderer draws. Typed by the union, so a new kind can't be left out. */
  OVERLAY_KINDS: Readonly<Record<Overlay["kind"], true>> = { camera: true, highlight: true, image: true, redact: true, ripple: true, text: true },
  /**
   * Events that start before the event ahead of them.
   * @param {TimelineEvent[]} events - The timeline's events, in file order.
   * @returns {string[]} One problem per event out of order.
   */
  orderProblems = (events: readonly TimelineEvent[]): string[] => {
    const problems: string[] = [];
    let last = 0;
    for (const event of events) {
      if (event.start < last) {
        problems.push(`Event at ${String(event.start)}ms comes before the one at ${String(last)}ms.`);
      }
      last = event.start;
    }
    return problems;
  },
  /**
   * Action ids used more than once.
   * @param {ActionEvent[]} actions - The timeline's actions.
   * @returns {string[]} One problem per repeated id.
   */
  duplicateProblems = (actions: readonly ActionEvent[]): string[] => {
    const problems: string[] = [],
      seen = new Set<string>();
    for (const action of actions) {
      if (seen.has(action.id)) {
        problems.push(`Two actions are called "${action.id}".`);
      }
      seen.add(action.id);
    }
    return problems;
  },
  /**
   * Problems with one action: ending before it starts, or pointing at a missing screen.
   * @param {Timeline} timeline - The timeline the action belongs to.
   * @param {ActionEvent} event - The action.
   * @returns {string[]} What is wrong with it, if anything.
   */
  actionProblems = (timeline: Timeline, event: ActionEvent): string[] => {
    const problems: string[] = [];
    if (event.end < event.start) {
      problems.push(`Action "${event.id}" ends before it starts.`);
    }
    if (!(event.before in timeline.screens)) {
      problems.push(`Action "${event.id}" saw screen "${event.before}", which isn't in screens.`);
    }
    return problems;
  },
  /**
   * Values a replay couldn't swap: an empty one would match between every two characters.
   * @param {Timeline["values"]} values - The run's values, when it kept them.
   * @returns {string[]} One problem per empty value.
   */
  valueProblems = (values: Timeline["values"]): string[] =>
    Object.entries(values ?? {})
      .filter(([, value]) => value === "")
      .map(([name]) => `Value "${name}" is empty, so a replay can't find where it was typed.`),
  /**
   * Checks a timeline: events in order, action ids unique, every screen an action saw present,
   * no empty values.
   * @param {Timeline} timeline - The timeline to check.
   * @returns {string[]} The problems found; empty when it is sound.
   */
  checkTimeline = (timeline: Timeline): string[] => {
    const actions = actionsOf(timeline);
    return [
      ...orderProblems(timeline.events),
      ...duplicateProblems(actions),
      ...actions.flatMap((event) => actionProblems(timeline, event)),
      ...valueProblems(timeline.values),
    ];
  },
  /**
   * What is wrong with one line's anchor: an action the timeline doesn't have, or one that now
   * does something other than what the line was written for.
   * @param {Line} line - The line.
   * @param {Map<string, string>} actions - The timeline's actions' fingerprints, by id.
   * @returns {string[]} The problem, if there is one.
   */
  lineProblems = (line: Line, actions: ReadonlyMap<string, string>): string[] => {
    if (typeof line.anchor !== "object") {
      return [];
    }
    const now = actions.get(line.anchor.action);
    if (typeof now !== "string") {
      return [`The line "${line.text}" starts on action "${line.anchor.action}", which isn't in the timeline.`];
    }
    if (typeof line.for === "string" && line.for !== now) {
      return [`The line "${line.text}" was written for ${line.for}, but action "${line.anchor.action}" is ${now}.`];
    }
    return [];
  },
  /**
   * Checks that every line of a script is anchored on an action the timeline has, and the one
   * it was written for.
   * @param {Script} script - The script to check.
   * @param {Timeline} timeline - The timeline it narrates.
   * @returns {string[]} The problems found; empty when it is sound.
   */
  checkScript = (script: Script, timeline: Timeline): string[] => {
    const actions = actionFingerprints(timeline);
    return script.lines.flatMap((line) => lineProblems(line, actions));
  },
  /**
   * How long a clip plays on the output clock: a held frame for its duration, footage at its rate.
   * @param {Clip} clip - The clip.
   * @returns {number} Its length in milliseconds.
   */
  clipLength = (clip: Clip): number => {
    if ("hold" in clip) {
      return clip.duration;
    }
    return (clip.to - clip.from) / (clip.rate ?? NORMAL_RATE);
  },
  /**
   * Clips that don't start where the one before ended, and a total that misses the duration.
   * @param {Composition} composition - The composition.
   * @returns {string[]} One problem per gap or overlap, and one if the total is off.
   */
  clipProblems = (composition: Composition): string[] => {
    const problems: string[] = [];
    let at = 0;
    for (const clip of composition.video) {
      if (clip.at !== at) {
        problems.push(`A clip starts at ${String(clip.at)}ms; the one before it ends at ${String(at)}ms.`);
      }
      at = clip.at + clipLength(clip);
    }
    if (at !== composition.duration) {
      problems.push(`The clips run ${String(at)}ms; the film is ${String(composition.duration)}ms.`);
    }
    return problems;
  },
  /**
   * What's wrong with one overlay: a kind no renderer draws (a composition is JSON, and a plugin
   * can write any), or text in a style the composition doesn't define.
   * @param {Overlay} overlay - The overlay.
   * @param {Composition} composition - The composition, for its styles.
   * @returns {string[]} The problem, or none when it is sound.
   */
  overlayProblems = (overlay: Overlay, composition: Composition): string[] => {
    if (!Object.hasOwn(OVERLAY_KINDS, overlay.kind)) {
      return [`An overlay at ${String(overlay.at)}ms is a "${overlay.kind}", which no renderer draws: draw it as an image or text overlay.`];
    }
    if (overlay.kind === "text" && !(overlay.style in composition.styles)) {
      return [`The text "${overlay.text}" uses style "${overlay.style}", which isn't defined.`];
    }
    return [];
  },
  /**
   * Checks a composition: clips back to back and covering the duration, overlays of kinds a
   * renderer draws, and caption and text styles defined.
   * @param {Composition} composition - The composition to check.
   * @returns {string[]} The problems found; empty when it is sound.
   */
  checkComposition = (composition: Composition): string[] => [
    ...clipProblems(composition),
    ...composition.overlays.flatMap((overlay) => overlayProblems(overlay, composition)),
    ...composition.captions
      .filter((caption) => !(caption.style in composition.styles))
      .map((caption) => `The caption "${caption.text}" uses style "${caption.style}", which isn't defined.`),
  ];

export { checkComposition, checkScript, checkTimeline, clipLength };
