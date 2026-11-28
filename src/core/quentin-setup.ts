/**
 * What every command of `quentin()` works from: the config with its defaults applied, and
 * where progress goes. Kept apart so each command's file depends on this and not on the others.
 */
import type { Project } from "#core/project";
import type { QuentinConfig } from "#core/config";
import { openProject } from "#core/project";

interface Setup {
  config: QuentinConfig;
  /** Where projects live: the config's `dir`, or the default. */
  dir: string;
  /** What `render` and `film` make: the config's `formats`, or the default. */
  formats: readonly string[];
  log: (message: string) => void;
  /** A scenario's project folder, under `dir`. */
  projectOf: (id: string) => Project;
}

const DEFAULT_DIR = ".quentin",
  DEFAULT_FORMATS: readonly string[] = ["mp4", "vtt", "md"],
  /**
   * The config with its defaults applied, and where progress goes.
   * @param {QuentinConfig} config - The config.
   * @param {(message: string) => void} log - Where progress goes.
   * @returns {Setup} The setup every command works from.
   */
  setupOf = (config: QuentinConfig, log: (message: string) => void): Setup => {
    const dir = config.dir ?? DEFAULT_DIR;
    return { config, dir, formats: config.formats ?? DEFAULT_FORMATS, log, projectOf: (id) => openProject(dir, id) };
  };

export { DEFAULT_DIR, DEFAULT_FORMATS, setupOf };
export type { Setup };
