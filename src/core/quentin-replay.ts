/**
 * Replaying for `quentin()`: the scenario driven again from its saved run, into a scratch
 * folder first. Only a replay that reaches the outcome replaces the saved run, its screens and
 * its footage: the run a model drove is too dear to lose to a replay that got stuck.
 */
import { mkdir, rename, rm } from "node:fs/promises";
import { reasonOf, run, saveTimeline } from "#core/quentin-record";
import type { Project } from "#core/project";
import type { Scenario } from "#formats/scenario";
import type { Setup } from "#core/quentin-setup";
import type { Timeline } from "#formats/timeline";
import { openProject } from "#core/project";
import path from "node:path";
import { replayDirector } from "#core/directors";

/* A replay records here, inside the scenario's project, until it has earned replacing the saved run. */
const REPLAY = "replay",
  /**
   * The files a timeline points at: its screenshots and its footage.
   * @param {Timeline} timeline - The timeline.
   * @returns {string[]} Their paths, relative to its project, each once.
   */
  assetsOf = (timeline: Timeline): string[] => [
    ...new Set([...Object.values(timeline.screens).map(({ screenshot }) => screenshot.path), ...((timeline.footage && [timeline.footage.path]) ?? [])]),
  ],
  /**
   * A project folder emptied of an earlier run, so its files can't mix with the next one's.
   * @param {Project} project - The folder's project.
   * @returns {Promise<Project>} The same project, its folder gone until something is written.
   */
  emptied = async (project: Project): Promise<Project> => {
    await rm(project.root, { force: true, recursive: true });
    return project;
  },
  /**
   * Moves a replay's screens and footage from its scratch folder into the project, in place of
   * the saved run's, so the new timeline's paths point at its own files.
   * @param {Project} project - The scenario's project.
   * @param {Project} scratch - Where the replay recorded.
   * @param {{ replayed: Timeline; saved: Timeline }} runs - The replay's timeline and the one it replaces.
   * @returns {Promise<void>} Resolves once moved.
   */
  promote = async (project: Project, scratch: Project, runs: { replayed: Timeline; saved: Timeline }): Promise<void> => {
    await Promise.all(
      assetsOf(runs.saved).map(async (asset) => {
        await rm(path.join(project.root, asset), { force: true });
      }),
    );
    await Promise.all(
      assetsOf(runs.replayed).map(async (asset) => {
        await mkdir(path.dirname(path.join(project.root, asset)), { recursive: true });
        await rename(path.join(scratch.root, asset), path.join(project.root, asset));
      }),
    );
    await rm(scratch.root, { force: true, recursive: true });
  },
  /**
   * Drives a scenario again with a replay director. The run records into a scratch folder: one
   * that reaches the outcome replaces the saved run, its screens and its footage; one that gets
   * stuck leaves them as they were and is kept beside them, in `replay/`, to look at. The
   * config's middleware is left out: it steers a model (falling back, retrying), and a replay has none.
   * @param {Setup} setup - The config, projects folder and log.
   * @param {Scenario} scenario - The scenario.
   * @param {{ project: Project; saved: Timeline }} replaying - The project, and the saved run it plays.
   * @returns {Promise<Timeline>} The replay's timeline.
   */
  replayRun = async (setup: Setup, scenario: Scenario, replaying: { project: Project; saved: Timeline }): Promise<Timeline> => {
    const { project, saved } = replaying,
      { judge } = setup.config,
      director = replayDirector(saved, { ...(judge && { judge }) }),
      scratch = await emptied(openProject(project.root, REPLAY)),
      replayed = await run(setup, scenario, { director, middleware: [], project: scratch });
    if (!replayed.result.reached) {
      await scratch.writeTimeline(replayed);
      setup.log(`Kept the saved run of "${scenario.id}": the replay didn't reach the outcome (${reasonOf(replayed)}). It is in ${scratch.root}.`);
      return replayed;
    }
    await promote(project, scratch, { replayed, saved });
    return saveTimeline(project, replayed, setup.log);
  };

export { replayRun };
