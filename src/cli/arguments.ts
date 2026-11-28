/**
 * The command line, read into what to do: `quentin <command> [scenario] [options]`. Anything
 * it can't read is refused with one sentence naming the fix, before a config is loaded or an
 * app is driven.
 */
import { messageOf } from "#core/errors";
import { parseArgs } from "node:util";

type Command = (typeof COMMANDS)[number];

/** The command line split into options and words, before they mean anything. */
type Parsed = ReturnType<typeof parseArgs<{ allowPositionals: true; args: string[]; options: typeof OPTIONS; strict: true }>>;

/** One run of the command line, read. */
interface Invocation {
  command: Command;
  /** The config file, as given. */
  config: string;
  /** From `--format`; null to use the config's formats. */
  formats: string[] | null;
  /** The scenario's id; null when none was given. */
  id: string | null;
  /** From `--to`; null when not given. */
  to: string | null;
}

const COMMANDS = ["film", "record", "build", "render", "replay", "publish", "check", "list"] as const,
  DEFAULT_CONFIG = "quentin.config.ts",
  /* What each option's value looks like, for the error when one is missing. */
  EXAMPLES: Readonly<Record<string, string>> = { "--config": DEFAULT_CONFIG, "--format": "mp4,vtt", "--to": "folder" },
  NONE = 0,
  FIRST = 0,
  ONE = 1,
  /* The options each command takes beyond --config; any other is refused by name. */
  TAKES: Readonly<Record<Command, readonly string[]>> = {
    build: [],
    check: [],
    film: ["format"],
    list: [],
    publish: ["to"],
    record: [],
    render: ["format"],
    replay: [],
  },
  OPTIONS = {
    config: { type: "string" },
    format: { type: "string" },
    help: { short: "h", type: "boolean" },
    to: { type: "string" },
  } as const,
  HELP = `Quentin drives your product through a scenario and makes a narrated film of it.

Usage: quentin <command> [scenario] [options]

Commands:
  film <id>      Record, build and render a scenario
  record <id>    Drive the app through the scenario and save what happened
  build <id>     Write the script and the film's plan from the saved run
  render <id>    Make the films from the saved plan
  replay <id>    Drive the app again from the saved run, with no model
  publish <id>   Send the latest films to a sink
  check <id>     Check the saved files
  list           List the scenarios in the config

Options:
  --config <file>   The config file (default: ${DEFAULT_CONFIG})
  --format <list>   What to render, comma separated, such as mp4,vtt (film and render)
  --to <sink>       The sink to publish to (default: the only one in the config)
  -h, --help        Show this
`,
  /**
   * Whether a word is a command.
   * @param {string} word - The first word on the command line.
   * @returns {boolean} True when it names a command.
   */
  isCommand = (word: string): word is Command => COMMANDS.some((command) => command === word),
  /**
   * Node's error for a bad option, in one plain sentence.
   * @param {unknown} error - What parseArgs threw.
   * @returns {Error} The error to show.
   */
  plainOptionError = (error: unknown): Error => {
    const message = messageOf(error),
      option = /'(?<option>-[^' ]+)/u.exec(message)?.groups?.option ?? "",
      long = /--[\w-]+/u.exec(message)?.[FIRST] ?? option;
    if (message.startsWith("Unknown option")) {
      return new Error(`There's no ${option} option: run quentin --help to see them.`);
    }
    if (message.includes("does not take an argument")) {
      return new Error(`${long} takes no value.`);
    }
    if (message.includes("argument missing")) {
      return new Error(`${long} needs a value, such as ${long} ${EXAMPLES[long] ?? "<value>"}.`);
    }
    return new Error(message);
  },
  /**
   * Reads the words and options, leaving their meaning for later.
   * @param {string[]} argv - The arguments after `quentin`.
   * @returns {Parsed} The options and words.
   */
  read = (argv: string[]): Parsed => {
    try {
      return parseArgs({ allowPositionals: true, args: argv, options: OPTIONS, strict: true });
    } catch (error) {
      throw plainOptionError(error);
    }
  },
  /**
   * Splits `--format mp4, vtt` into its formats.
   * @param {string | undefined} given - The option's value, if given.
   * @returns {string[] | null} The formats, or null when the option wasn't given.
   */
  formatsOf = (given?: string): string[] | null => {
    if (typeof given !== "string") {
      return null;
    }
    const formats = given
      .split(",")
      .map((format) => format.trim())
      .filter((format) => format !== "");
    if (formats.length === NONE) {
      throw new Error("--format needs at least one format, such as --format mp4,vtt.");
    }
    return formats;
  },
  /**
   * Refuses an option the command doesn't use, so it isn't silently ignored.
   * @param {Command} command - The command.
   * @param {Record<string, unknown>} values - The options given.
   * @returns {void}
   */
  refuseUnused = (command: Command, values: Record<string, unknown>): void => {
    const unused = ["format", "to"].find((name) => name in values && !TAKES[command].includes(name));
    if (typeof unused === "string") {
      throw new TypeError(`${command} doesn't take --${unused}.`);
    }
  },
  /**
   * The command a word names.
   * @param {string | undefined} word - The first word, if any.
   * @returns {Command} The command.
   */
  commandOf = (word?: string): Command => {
    if (typeof word === "string" && isCommand(word)) {
      return word;
    }
    throw new Error(`"${word ?? ""}" isn't a command: use film, record, build, render, replay, publish, check or list.`);
  },
  /**
   * The scenario's id from the words after the command: one at most, none for list.
   * @param {Command} command - The command.
   * @param {string[]} rest - The words after it.
   * @returns {string | null} The id, or null when none was given.
   */
  idOf = (command: Command, rest: string[]): string | null => {
    const [id] = rest;
    if (command === "list" && rest.length > NONE) {
      throw new Error("list takes no scenario: run quentin list.");
    }
    if (rest.length > ONE) {
      throw new Error(`${command} takes one scenario at a time: quentin ${command} <id>.`);
    }
    return id ?? null;
  },
  /**
   * What the words and options ask for, once a command was given.
   * @param {string} word - The command's word.
   * @param {string[]} rest - The words after it.
   * @param {Parsed["values"]} values - The options.
   * @returns {Invocation} What to do.
   */
  invocationOf = (word: string, rest: string[], values: Parsed["values"]): Invocation => {
    const command = commandOf(word);
    refuseUnused(command, values);
    return { command, config: values.config ?? DEFAULT_CONFIG, formats: formatsOf(values.format), id: idOf(command, rest), to: values.to ?? null };
  },
  /**
   * Reads the command line.
   * @param {string[]} argv - The arguments after `quentin`.
   * @returns {Invocation | "help"} What to do, or "help" when the help was asked for or nothing was given.
   */
  parseArguments = (argv: string[]): Invocation | "help" => {
    const { positionals, values } = read(argv),
      [word, ...rest] = positionals;
    if (values.help === true || typeof word !== "string") {
      return "help";
    }
    return invocationOf(word, rest, values);
  };

export { HELP, parseArguments };
export type { Command, Invocation };
