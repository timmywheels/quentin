/**
 * The local audio tools the voices share: ffmpeg to convert and cut, ffprobe to measure.
 */
import type { AssetRef, Ms } from "#formats/timeline";
import { run } from "#core/exec";

/** A stored clip of one line, and how long it plays. */
interface Clip {
  asset: AssetRef;
  ms: Ms;
}

const COUNT_FROM = 1,
  FIRST_LINE = 0,
  MS_PER_SECOND = 1000,
  /**
   * How long an audio file plays, by ffprobe.
   * @param {string} file - The audio file.
   * @returns {Promise<number>} Its length in whole milliseconds.
   */
  audioMs = async (file: string): Promise<number> => {
    const printed = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]),
      seconds = Number(printed);
    if (printed.trim() !== "" && Number.isFinite(seconds)) {
      return Math.round(seconds * MS_PER_SECOND);
    }
    throw new Error(`ffprobe couldn't tell how long ${file} plays.`);
  },
  /**
   * Refuses a line that can't be said.
   * @param {string[]} lines - The lines to say.
   * @returns {void} Nothing; throws on an empty line.
   */
  checkLines = (lines: string[]): void => {
    const empty = lines.findIndex((line) => line.trim() === "");
    if (empty >= FIRST_LINE) {
      throw new Error(`Line ${String(empty + COUNT_FROM)} is empty: there is nothing to say.`);
    }
  },

  /**
   * Makes a clip per line, making a line said twice only once: clips are stored by their
   * words, so two makings would write the same file at the same time.
   * @param {string[]} lines - The lines, in order.
   * @param {(line: string, index: number) => Promise<Clip>} make - Makes and stores one line's clip; given its first position.
   * @returns {Promise<Clip[]>} A clip per line, in order.
   */
  eachLineOnce = async (lines: string[], make: (line: string, index: number) => Promise<Clip>): Promise<Clip[]> => {
    const clips = new Map(
      await Promise.all(
        [...new Set(lines)].map(async (line): Promise<[string, Clip]> => [line, await make(line, lines.indexOf(line))]),
      ),
    );
    return lines.flatMap((line) => clips.get(line) ?? []);
  },
  /**
   * Converts or cuts audio with ffmpeg, overwriting the output.
   * @param {string} input - The file to read.
   * @param {string[]} options - Output options, such as a codec or a time range.
   * @param {string} output - The file to write; its extension picks the container.
   * @returns {Promise<void>} Resolves once written.
   */
  ffmpeg = async (input: string, options: string[], output: string): Promise<void> => {
    await run("ffmpeg", ["-y", "-loglevel", "error", "-i", input, ...options, output]);
  };

export { audioMs, checkLines, eachLineOnce, ffmpeg };
export type { Clip };
