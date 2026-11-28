/**
 * The programmatic API: one config in, the seven things Quentin does out. Each command reads
 * what the one before it saved in the scenario's project folder, so any of them runs on its
 * own: build without the app, render without a model, publish without rendering again.
 */
import type { Output, Build as Result } from "#contracts/plugins";
import { checkSaved, clearRenders, findable, savedBuild, savedRenders, savedTimeline } from "#core/quentin-saved";
import { drive, reasonOf } from "#core/quentin-record";
import { jobFor, scenarioOf, sinkOf } from "#core/quentin-find";
import type { Job } from "#core/quentin-find";
import type { QuentinConfig } from "#core/config";
import type { Scenario } from "#formats/scenario";
import type { Setup } from "#core/quentin-setup";
import type { Timeline } from "#formats/timeline";
import { buildProject } from "#core/quentin-build";
import { replayRun } from "#core/quentin-replay";
import { setupOf } from "#core/quentin-setup";

interface Quentin {
  /** Builds the saved timeline into a script and a composition: no app needed. */
  build: (id: string) => Promise<Result>;
  /** Checks the saved files; an empty list means they are sound. */
  check: (id: string) => Promise<string[]>;
  /** Records, builds and renders. */
  film: (id: string) => Promise<Output[]>;
  /** Sends the latest renders to a sink, by its name in the config. */
  publish: (id: string, sink: string) => Promise<{ url: string }>;
  /** Drives the app through the scenario and saves the timeline. */
  record: (id: string) => Promise<Timeline>;
  /** Renders the saved composition in each format; default the config's formats. */
  render: (id: string, formats?: string[]) => Promise<Output[]>;
  /** Drives the app again from the saved timeline, with no model. */
  replay: (id: string) => Promise<Timeline>;
}

const FIRST = 0,
  NEXT = 1,
  /**
   * Progress nobody asked to see.
   * @returns {void}
   */
  quiet = (): void => {
    /* No log was given: the caller only wants the results. */
  },
  /**
   * Records a scenario with the config's director and middleware.
   * @param {Setup} setup - The config, projects and log.
   * @param {Scenario} scenario - The scenario.
   * @returns {Promise<Timeline>} The timeline, saved.
   */
  recordScenario = async (setup: Setup, scenario: Scenario): Promise<Timeline> => {
    const { director, middleware = [] } = setup.config,
      timeline = await drive(setup, scenario, { director, middleware, project: setup.projectOf(scenario.id) });
    return timeline;
  },
  /**
   * Drives a scenario again from its saved timeline, with no model. Only a replay that reaches
   * the outcome replaces the saved run.
   * @param {Setup} setup - The config, projects and log.
   * @param {Scenario} scenario - The scenario.
   * @returns {Promise<Timeline>} The replay's timeline: saved over the old one when it reached the outcome.
   */
  replayScenario = async (setup: Setup, scenario: Scenario): Promise<Timeline> => {
    const project = setup.projectOf(scenario.id),
      timeline = await replayRun(setup, scenario, { project, saved: await savedTimeline(project) });
    return timeline;
  },
  /**
   * Builds a scenario's saved timeline. The saved script goes in too, so its locked lines stay.
   * The renders made before are removed: they show the last build, not this one.
   * @param {Setup} setup - The config, projects and log.
   * @param {Scenario} scenario - The scenario.
   * @returns {Promise<Result>} The finished build, saved.
   */
  buildScenario = async (setup: Setup, scenario: Scenario): Promise<Result> => {
    const project = setup.projectOf(scenario.id),
      [timeline, script] = await Promise.all([savedTimeline(project), project.readScript()]),
      built = await buildProject(setup, project, { script, timeline });
    await clearRenders(project);
    return built;
  },
  /**
   * Renders one job into the scenario's project.
   * @param {Job} job - The format and its renderer.
   * @param {Result} built - The saved build.
   * @param {Setup & { id: string }} where - The log, and the scenario whose project renders go to.
   * @returns {Promise<Output>} The output, stored where publish finds it.
   */
  renderJob = async (job: Job, built: Result, where: Setup & { id: string }): Promise<Output> => {
    where.log(`Rendering ${job.format}`);
    const asset = await job.renderer.render(built, job.format, where.projectOf(where.id).store);
    return { asset: findable(asset, where.id, job.format), format: job.format };
  },
  /**
   * Renders the jobs one after another: a film render already uses every core it can get.
   * @param {Job[]} jobs - What is left to render.
   * @param {Result} built - The saved build.
   * @param {Setup & { id: string }} where - The log, and the scenario whose project renders go to.
   * @returns {Promise<Output[]>} One output per job, in order.
   */
  renderEach = async (jobs: Job[], built: Result, where: Setup & { id: string }): Promise<Output[]> => {
    const job = jobs[FIRST];
    if (!job) {
      return [];
    }
    return [await renderJob(job, built, where), ...(await renderEach(jobs.slice(NEXT), built, where))];
  },
  /**
   * Renders the saved build in each format. Every format's renderer is found before any
   * rendering starts, so a missing one fails at once rather than after a long film.
   * @param {Setup} setup - The config, projects and log.
   * @param {Scenario} scenario - The scenario.
   * @param {readonly string[]} formats - The formats to make.
   * @returns {Promise<Output[]>} What was written.
   */
  renderScenario = async (setup: Setup, scenario: Scenario, formats: readonly string[]): Promise<Output[]> => {
    const jobs = formats.map((format) => jobFor(setup.config, format)),
      built = await savedBuild(setup.projectOf(scenario.id)),
      outputs = await renderEach(jobs, built, { ...setup, id: scenario.id });
    return outputs;
  },
  /**
   * Records, builds and renders. A run that didn't reach its outcome stops after recording,
   * its timeline saved: a film of it would show something that didn't work as if it had.
   * @param {Setup} setup - The config, projects and log.
   * @param {Scenario} scenario - The scenario.
   * @returns {Promise<Output[]>} What was written.
   */
  filmScenario = async (setup: Setup, scenario: Scenario): Promise<Output[]> => {
    const timeline = await recordScenario(setup, scenario);
    if (!timeline.result.reached) {
      throw new Error(`"${scenario.id}" didn't reach its outcome, so there's no film: ${reasonOf(timeline)}`);
    }
    await buildScenario(setup, scenario);
    return renderScenario(setup, scenario, setup.formats);
  },
  /**
   * Sends a scenario's latest renders to a sink.
   * @param {Setup} setup - The config, projects and log.
   * @param {Scenario} scenario - The scenario.
   * @param {string} name - The sink's name in the config.
   * @returns {Promise<{ url: string }>} Where the sink put them.
   */
  publishScenario = async (setup: Setup, scenario: Scenario, name: string): Promise<{ url: string }> => {
    const sink = sinkOf(setup.config, name),
      project = setup.projectOf(scenario.id),
      outputs = await savedRenders(project);
    if (outputs.length === FIRST) {
      throw new Error(`"${scenario.id}" has nothing rendered yet: run quentin render ${scenario.id} first.`);
    }
    // Refuses renders of a composition built from another run: the timeline was recorded over since.
    await savedBuild(project);
    setup.log(`Publishing ${outputs.map(({ format }) => format).join(", ")} to ${name}`);
    return sink.publish(outputs, { timeline: scenario.id, title: scenario.title }, project.store);
  },
  /**
   * Quentin, set up with a config. Every command first finds its scenario, so an unknown id
   * fails at once with the ids the config has.
   * @param {QuentinConfig} config - The config.
   * @param {{ log?: (message: string) => void }} [options] - `log`: where progress goes; default nowhere.
   * @returns {Quentin} Record, build, render, film, replay, check and publish.
   */
  quentin = (config: QuentinConfig, options: { log?: (message: string) => void } = {}): Quentin => {
    const setup = setupOf(config, options.log ?? quiet),
      find = (id: string): Scenario => scenarioOf(config, id);
    return {
      build: async (id) => {
        const built = await buildScenario(setup, find(id));
        return built;
      },
      check: async (id) => {
        const problems = await checkSaved(setup.projectOf(find(id).id));
        return problems;
      },
      film: async (id) => {
        const outputs = await filmScenario(setup, find(id));
        return outputs;
      },
      publish: async (id, sink) => {
        const published = await publishScenario(setup, find(id), sink);
        return published;
      },
      record: async (id) => {
        const timeline = await recordScenario(setup, find(id));
        return timeline;
      },
      render: async (id, formats = [...setup.formats]) => {
        const outputs = await renderScenario(setup, find(id), formats);
        return outputs;
      },
      replay: async (id) => {
        const timeline = await replayScenario(setup, find(id));
        return timeline;
      },
    };
  };

export { quentin };
export type { Quentin };
