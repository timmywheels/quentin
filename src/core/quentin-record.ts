/**
 * Recording for `quentin()`: a scenario run on a fresh surface from the config, its timeline
 * saved whether or not it got there, and one line saying how it went.
 */
import type { Director, Middleware } from "#contracts/plugins";
import { actionFingerprints, actionsOf } from "#formats/events";
import type { Line } from "#formats/script";
import type { Project } from "#core/project";
import type { Scenario } from "#formats/scenario";
import type { Setup } from "#core/quentin-setup";
import type { Timeline } from "#formats/timeline";
import { record } from "#core/record";
import { surfaceFor } from "#core/quentin-find";

/** Who drives a recording, what wraps it, and the project it saves into. */
interface Driving {
  director: Director;
  middleware: Middleware[];
  project: Project;
}

const LAST = -1,
  NONE = 0,
  /**
   * Why a run stopped short: the last note it left, which says so.
   * @param {Timeline} timeline - The run's timeline.
   * @returns {string} The reason.
   */
  reasonOf = (timeline: Timeline): string => {
    const note = timeline.events.filter((event) => event.kind === "note").at(LAST);
    return note?.text ?? "the check at the end says the outcome isn't on screen.";
  },
  /**
   * One line saying how a recording went.
   * @param {Timeline} timeline - The run's timeline.
   * @returns {string} The line.
   */
  outcomeLine = (timeline: Timeline): string => {
    const actions = actionsOf(timeline).length,
      done = `Recorded "${timeline.id}": ${String(actions)} actions`;
    if (timeline.result.reached) {
      return `${done}, reached the outcome.`;
    }
    return `${done}, didn't reach the outcome: ${reasonOf(timeline)}`;
  },
  /**
   * Whether a locked line's action now does something other than what the line was written
   * for: its `for`, or (in a script written before lines carried one) what the old run did there.
   * @param {Line} line - A line of the saved script.
   * @param {{ now: Map<string, string>; was: Map<string, string> }} runs - Each run's action fingerprints, by id.
   * @returns {boolean} True when the line must go.
   */
  moved = (line: Line, runs: { now: ReadonlyMap<string, string>; was: ReadonlyMap<string, string> }): boolean => {
    if (line.locked !== true || typeof line.anchor !== "object") {
      return false;
    }
    const wrote = line.for ?? runs.was.get(line.anchor.action);
    return typeof wrote === "string" && wrote !== runs.now.get(line.anchor.action);
  },
  /**
   * Leaves out of the saved script the locked lines whose action now does something else. Action
   * ids are positions (a1, a2, ...), so a new run's a3 may be another step entirely, and a
   * locked line kept on it would be voiced over the wrong thing.
   * @param {Project} project - The scenario's project.
   * @param {{ after: Timeline; before: Timeline | null }} runs - The timeline being replaced, if there was one, and the new one.
   * @param {Setup["log"]} log - Where each line left out is reported.
   * @returns {Promise<void>} Resolves once the script is saved.
   */
  keepLockedLines = async (project: Project, runs: { after: Timeline; before: Timeline | null }, log: Setup["log"]): Promise<void> => {
    const script = await project.readScript(),
      fingerprints = { now: actionFingerprints(runs.after), was: (runs.before && actionFingerprints(runs.before)) ?? new Map<string, string>() },
      gone = (script?.lines ?? []).filter((line) => moved(line, fingerprints));
    if (!script || gone.length === NONE) {
      return;
    }
    for (const line of gone) {
      log(`Left out the locked line "${line.text}": its action does something else in the new run.`);
    }
    await project.writeScript({ ...script, lines: script.lines.filter((line) => !gone.includes(line)) });
  },
  /**
   * Saves a run's timeline over the saved one and says how it went.
   * @param {Project} project - The scenario's project.
   * @param {Timeline} timeline - The run's timeline.
   * @param {Setup["log"]} log - Where progress goes.
   * @returns {Promise<Timeline>} The timeline, saved.
   */
  saveTimeline = async (project: Project, timeline: Timeline, log: Setup["log"]): Promise<Timeline> => {
    await keepLockedLines(project, { after: timeline, before: await project.readTimeline() }, log);
    await project.writeTimeline(timeline);
    log(outcomeLine(timeline));
    return timeline;
  },
  /**
   * Runs a scenario on a fresh surface, keeping its screens and footage in the project's store.
   * @param {Setup} setup - The config, projects folder and log.
   * @param {Scenario} scenario - The scenario.
   * @param {Driving} driving - Who drives, what wraps it, and the project to record into.
   * @returns {Promise<Timeline>} The timeline, not saved.
   */
  run = async (setup: Setup, scenario: Scenario, driving: Driving): Promise<Timeline> => {
    const { config, log } = setup,
      timeline = await record({
        director: driving.director,
        log,
        middleware: driving.middleware,
        /* The one wall-clock read: builds stay deterministic because it is passed in from here. */
        recordedAt: new Date().toISOString(),
        scenario,
        store: driving.project.store,
        surface: surfaceFor(config, scenario),
        ...(config.judge && { judge: config.judge }),
      });
    return timeline;
  },
  /**
   * Runs a scenario on a fresh surface and saves its timeline, whether or not it got there.
   * @param {Setup} setup - The config, projects folder and log.
   * @param {Scenario} scenario - The scenario.
   * @param {Driving} driving - Who drives, what wraps it, and the project to save into.
   * @returns {Promise<Timeline>} The timeline.
   */
  drive = async (setup: Setup, scenario: Scenario, driving: Driving): Promise<Timeline> => saveTimeline(driving.project, await run(setup, scenario, driving), setup.log);

export { drive, reasonOf, run, saveTimeline };
export type { Driving };
