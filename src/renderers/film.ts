/**
 * Running ffmpeg for one film: the work files go to a scratch folder, ffmpeg writes the film
 * there, and the film moves into the store. The scratch folder is removed whatever happens,
 * so a failed render leaves nothing behind.
 */
import type { Build, Store } from "#contracts/plugins";
import type { AssetRef } from "#formats/timeline";
import type { Format } from "#renderers/types";
import { composed } from "#renderers/composed";
import { ffmpegArgs } from "#renderers/args";
import { messageOf } from "#core/errors";
import path from "node:path";
import { prepareWork } from "#renderers/work";
import { rm } from "node:fs/promises";
import { run } from "#core/exec";

/** How to run ffmpeg. */
interface Settings {
  binary: string;
  crf: number | null;
}

/** One film to make. */
interface Request {
  build: Build;
  format: Format;
  /** Where the film goes in the store: renderName(id, format). */
  name: string;
  store: Store;
}

/** Room for ffmpeg's error output; at this log level it prints nothing else. */
const OUTPUT_BUFFER = 16_777_216,
  /**
   * Runs ffmpeg, naming the film and quoting ffmpeg's own words when it fails.
   * @param {string} binary - The ffmpeg to run.
   * @param {string[]} args - Its arguments.
   * @param {string} name - The film being made.
   * @returns {Promise<void>} Resolves once ffmpeg has written the film.
   */
  runFfmpeg = async (binary: string, args: readonly string[], name: string): Promise<void> => {
    try {
      await run(binary, args, { maxBuffer: OUTPUT_BUFFER });
    } catch (error) {
      throw new Error(`ffmpeg couldn't render ${name}: ${messageOf(error)}`, { cause: error });
    }
  },
  /**
   * Renders a build's composition and moves the film into the store.
   * @param {Settings} settings - The ffmpeg to run and the quality.
   * @param {Request} request - What to render, as what, and the store to keep it in.
   * @returns {Promise<AssetRef>} The film, at renders/<timeline id>.<format>.
   */
  renderFilm = async (settings: Settings, request: Request): Promise<AssetRef> => {
    const composition = composed(request.build, "a film"),
      { format, name, store } = request,
      work = await prepareWork(composition, (asset) => store.path(asset)),
      output = path.join(work, `film.${format}`);
    try {
      await runFfmpeg(settings.binary, ffmpegArgs({ composition, crf: settings.crf, format, output, path: (asset) => store.path(asset), work }), name);
      return await store.take(name, output);
    } finally {
      await rm(work, { force: true, recursive: true });
    }
  };

export { renderFilm };
