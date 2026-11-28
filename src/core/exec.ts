/**
 * Running a command-line tool (ffmpeg, ffprobe, say, xcrun). Arguments go straight to the
 * binary with no shell, so a line of narration or a file name can never be read as a command.
 * A failure names the binary and the last thing it printed to stderr, which is where tools
 * put the reason.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";

/** How much output to accept. */
interface RunOptions {
  /** Bytes of stdout or stderr before the run fails; Node's default is 1 MiB. */
  maxBuffer?: number;
}

/** What a tool printed. */
interface Printed {
  stderr: string;
  stdout: string;
}

const LAST = -1,
  // oxlint-disable-next-line typescript/strict-void-return -- Node's documented promisify(execFile); the ChildProcess it returns is unused.
  execute = promisify(execFile),
  /**
   * The last non-empty line of some text.
   * @param {string} text - What a tool printed.
   * @returns {string} Its last line, or "" when it printed nothing.
   */
  lastLine = (text: string): string => text.trim().split("\n").at(LAST)?.trim() ?? "",
  /**
   * How a tool that printed no reason ended.
   * @param {Error} error - What execFile threw.
   * @returns {string} Its exit code or the signal that stopped it.
   */
  howItEnded = (error: Error): string => {
    if ("code" in error && typeof error.code === "number") {
      return `it exited with code ${String(error.code)}`;
    }
    if ("signal" in error && typeof error.signal === "string") {
      return `it was stopped by ${error.signal}`;
    }
    return lastLine(error.message);
  },
  /**
   * Why a tool failed, in a line.
   * @param {unknown} error - What execFile threw.
   * @returns {string} Its stderr's last line; or, when it printed none, how it ended.
   */
  reason = (error: unknown): string => {
    if (!(error instanceof Error)) {
      return String(error);
    }
    if ("code" in error && error.code === "ENOENT") {
      return "it isn't installed or isn't on the PATH (ENOENT)";
    }
    if ("stderr" in error && typeof error.stderr === "string" && lastLine(error.stderr) !== "") {
      return lastLine(error.stderr);
    }
    return howItEnded(error);
  },
  /**
   * The error to throw when a tool fails, keeping what execFile threw as its cause.
   * @param {string} binary - The tool.
   * @param {unknown} error - What execFile threw.
   * @returns {Error} The error, naming the tool and its reason.
   */
  failure = (binary: string, error: unknown): Error => new Error(`${binary} failed: ${reason(error)}`, { cause: error }),
  /**
   * Runs a tool and gives back both of what it printed, for a tool that reports on stderr.
   * @param {string} binary - The tool: a name on the PATH, or a path.
   * @param {readonly string[]} args - Its arguments, each passed as is.
   * @param {RunOptions} [options] - How much output to accept.
   * @returns {Promise<Printed>} Its stdout and stderr.
   */
  runPrinted = async (binary: string, args: readonly string[], options: RunOptions = {}): Promise<Printed> => {
    try {
      const { stderr, stdout } = await execute(binary, args, { ...options, encoding: "utf8" });
      return { stderr, stdout };
    } catch (error) {
      throw failure(binary, error);
    }
  },
  /**
   * Runs a tool and gives back what it printed.
   * @param {string} binary - The tool: a name on the PATH, or a path.
   * @param {readonly string[]} args - Its arguments, each passed as is.
   * @param {RunOptions} [options] - How much output to accept.
   * @returns {Promise<string>} Its stdout.
   */
  run = async (binary: string, args: readonly string[], options: RunOptions = {}): Promise<string> => {
    const { stdout } = await runPrinted(binary, args, options);
    return stdout;
  },
  /**
   * Runs a tool that prints bytes, such as raw video frames.
   * @param {string} binary - The tool: a name on the PATH, or a path.
   * @param {readonly string[]} args - Its arguments, each passed as is.
   * @param {RunOptions} [options] - How much output to accept.
   * @returns {Promise<Buffer>} Its stdout, as bytes.
   */
  runBytes = async (binary: string, args: readonly string[], options: RunOptions = {}): Promise<Buffer> => {
    try {
      const { stdout } = await execute(binary, args, { ...options, encoding: "buffer" });
      return stdout;
    } catch (error) {
      throw failure(binary, error);
    }
  };

export { run, runBytes, runPrinted };
export type { Printed, RunOptions };
