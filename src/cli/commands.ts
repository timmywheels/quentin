/**
 * What each command does once its config is loaded: call `quentin()`, print short progress
 * lines as it goes, and end with what it wrote. A command that can't finish throws one plain
 * sentence, which the runner prints before exiting with 1.
 */
import type { Command, Invocation } from "#cli/arguments";
import type { Io } from "#cli/io";
import type { Output } from "#contracts/plugins";
import type { QuentinConfig } from "#core/config";
import type { Timeline } from "#formats/timeline";
import path from "node:path";
import { quentin } from "#core/quentin";

/** One command's work, given what was asked, the loaded config and where to write. */
type Perform = (invocation: Invocation, config: QuentinConfig, io: Io) => Promise<void>;

const FIRST = 0,
  ONLY = 1,
  GAP = 2,
  /**
   * Quentin for this config, its progress written as lines, the formats `--format` asked for.
   * @param {Invocation} invocation - What was asked.
   * @param {QuentinConfig} config - The loaded config.
   * @param {Io} io - Where progress goes.
   * @returns {ReturnType<typeof quentin>} The commands.
   */
  films = (invocation: Invocation, config: QuentinConfig, io: Io): ReturnType<typeof quentin> =>
    quentin(
      { ...config, ...(invocation.formats && { formats: invocation.formats }) },
      {
        log: (message) => {
          io.out(`${message}\n`);
        },
      },
    ),
  /**
   * The scenario a command names, or an error giving an id to try.
   * @param {Invocation} invocation - What was asked.
   * @param {QuentinConfig} config - The loaded config.
   * @returns {string} The id.
   */
  idOf = (invocation: Invocation, config: QuentinConfig): string => {
    const example = config.scenarios.at(FIRST)?.id ?? "<id>";
    if (invocation.id === null) {
      throw new Error(`Name the scenario to ${invocation.command}, such as quentin ${invocation.command} ${example}.`);
    }
    return invocation.id;
  },
  /**
   * The sink to publish to: `--to`, or the config's only sink.
   * @param {Invocation} invocation - What was asked.
   * @param {QuentinConfig} config - The loaded config.
   * @returns {string} The sink's name.
   */
  sinkOf = (invocation: Invocation, config: QuentinConfig): string => {
    const names = Object.keys(config.sinks ?? {}),
      [only] = names;
    if (invocation.to !== null) {
      return invocation.to;
    }
    if (names.length === ONLY && typeof only === "string") {
      return only;
    }
    throw new Error(`Name the sink with --to, such as --to ${only ?? "folder"}: the config has ${names.join(", ") || "none yet"}.`);
  },
  /**
   * Writes the closing list of files.
   * @param {Io} io - Where to write, and the folder paths are shown from.
   * @param {string[]} files - The files' absolute paths.
   * @returns {void}
   */
  wrote = (io: Io, files: string[]): void => {
    io.out(`Wrote:\n${files.map((file) => `  ${path.relative(io.cwd, file)}\n`).join("")}`);
  },
  /**
   * A scenario's project folder.
   * @param {QuentinConfig} config - The loaded config, its `dir` absolute.
   * @param {string} id - The scenario's id.
   * @returns {string} The folder.
   */
  rootOf = (config: QuentinConfig, id: string): string => path.join(config.dir ?? "", id),
  /**
   * Lists the files a render wrote.
   * @param {Io} io - Where to write.
   * @param {QuentinConfig} config - The loaded config.
   * @param {{ id: string; outputs: Output[] }} rendered - The scenario and what was written.
   * @returns {void}
   */
  wroteOutputs = (io: Io, config: QuentinConfig, rendered: { id: string; outputs: Output[] }): void => {
    wrote(
      io,
      rendered.outputs.map(({ asset }) => path.join(rootOf(config, rendered.id), asset.path)),
    );
  },
  /**
   * Ends a recording: its timeline listed when it reached the outcome, an error when it didn't
   * (the progress line before it gave the reason).
   * @param {Io} io - Where to write.
   * @param {QuentinConfig} config - The loaded config.
   * @param {Timeline} timeline - The run's timeline, saved.
   * @returns {void}
   */
  recorded = (io: Io, config: QuentinConfig, timeline: Timeline): void => {
    const file = path.join(rootOf(config, timeline.id), "timeline.json");
    if (!timeline.result.reached) {
      throw new Error(`"${timeline.id}" didn't reach its outcome; what it did is saved in ${path.relative(io.cwd, file)}.`);
    }
    wrote(io, [file]);
  },
  /**
   * The scenarios in the config, one per line: id, then title.
   * @param {Io} io - Where to write.
   * @param {QuentinConfig} config - The loaded config.
   * @returns {void}
   */
  listScenarios = (io: Io, config: QuentinConfig): void => {
    const width = Math.max(ONLY, ...config.scenarios.map(({ id }) => id.length)) + GAP;
    if (config.scenarios.length < ONLY) {
      throw new Error("The config has no scenarios yet: add one under scenarios.");
    }
    io.out(config.scenarios.map(({ id, title }) => `${id.padEnd(width)}${title}\n`).join(""));
  },
  /**
   * Prints each problem the check found, and fails when there are any.
   * @param {Io} io - Where to write.
   * @param {string} id - The scenario's id.
   * @param {string[]} problems - What the check found.
   * @returns {void}
   */
  checked = (io: Io, id: string, problems: string[]): void => {
    if (problems.length > FIRST) {
      io.out(problems.map((problem) => `  ${problem}\n`).join(""));
      throw new Error(`"${id}" has ${String(problems.length)} problems in its saved files.`);
    }
    io.out(`"${id}"'s saved files are sound.\n`);
  },
  PERFORM: Readonly<Record<Command, Perform>> = {
    build: async (invocation, config, io) => {
      const id = idOf(invocation, config),
        built = await films(invocation, config, io).build(id),
        root = rootOf(config, id);
      wrote(io, [built.script && path.join(root, "script.json"), built.composition && path.join(root, "composition.json")].filter((file) => typeof file === "string"));
    },
    check: async (invocation, config, io) => {
      const id = idOf(invocation, config);
      checked(io, id, await films(invocation, config, io).check(id));
    },
    film: async (invocation, config, io) => {
      const id = idOf(invocation, config);
      wroteOutputs(io, config, { id, outputs: await films(invocation, config, io).film(id) });
    },
    list: async (_invocation, config, io) => {
      // Nothing to wait for, but every command is async: the others drive, build and render.
      await Promise.resolve();
      listScenarios(io, config);
    },
    publish: async (invocation, config, io) => {
      const id = idOf(invocation, config),
        { url } = await films(invocation, config, io).publish(id, sinkOf(invocation, config));
      io.out(`Published "${id}": ${url}\n`);
    },
    record: async (invocation, config, io) => {
      const id = idOf(invocation, config);
      recorded(io, config, await films(invocation, config, io).record(id));
    },
    render: async (invocation, config, io) => {
      const id = idOf(invocation, config);
      wroteOutputs(io, config, { id, outputs: await films(invocation, config, io).render(id) });
    },
    replay: async (invocation, config, io) => {
      const id = idOf(invocation, config);
      recorded(io, config, await films(invocation, config, io).replay(id));
    },
  },
  /**
   * Runs a command.
   * @param {Invocation} invocation - What was asked.
   * @param {QuentinConfig} config - The loaded config, its `dir` absolute.
   * @param {Io} io - Where to write.
   * @returns {Promise<void>} Resolves once done; rejects with one plain sentence when it can't finish.
   */
  perform = async (invocation: Invocation, config: QuentinConfig, io: Io): Promise<void> => {
    await PERFORM[invocation.command](invocation, config, io);
  };

export { perform };
