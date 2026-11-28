/**
 * The command line, start to finish: read the arguments, load the config, run the command.
 * Whatever goes wrong ends as one plain sentence and exit code 1, never a stack trace.
 */
import { HELP, parseArguments } from "#cli/arguments";
import type { Io } from "#cli/io";
import { firstLine } from "#core/errors";
import { loadConfig } from "#cli/load-config";
import { perform } from "#cli/commands";

const FAILED = 1,
  OK = 0,
  /**
   * Runs the command line.
   * @param {string[]} argv - The arguments after `quentin`.
   * @param {Io} io - Where output and errors go, and the folder paths are relative to.
   * @returns {Promise<number>} The exit code: 0 when the command finished, 1 when it didn't.
   */
  run = async (argv: string[], io: Io): Promise<number> => {
    try {
      const asked = parseArguments(argv);
      if (asked === "help") {
        io.out(HELP);
        return OK;
      }
      await perform(asked, await loadConfig(asked.config, io.cwd), io);
      return OK;
    } catch (error) {
      io.err(`${firstLine(error).trim()}\n`);
      return FAILED;
    }
  };

export { run };
