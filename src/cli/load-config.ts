/**
 * Loads `quentin.config.ts` for the command line. The file is imported as a module (tsx, which
 * the command registers, runs the TypeScript), checked, and its projects folder and brand files resolved against the
 * file's own folder, so a command finds the same films and logo from wherever it is run.
 */
import type { BrandFiles, QuentinConfig } from "#core/config";
import { DEFAULT_DIR } from "#core/quentin-setup";
import { access } from "node:fs/promises";
import { configFrom } from "#core/config";
import path from "node:path";
import { pathToFileURL } from "node:url";

/* What a config file may export its config as: the default export, or one named config. */
const EXPORTS = ["default", "config"] as const,
  /**
   * Whether a file is there.
   * @param {string} file - The file.
   * @returns {Promise<boolean>} True when it can be read.
   */
  exists = async (file: string): Promise<boolean> => {
    const found = await access(file).then(
      () => true,
      () => false,
    );
    return found;
  },
  /**
   * The config a module exports: its default export, or an export named `config`.
   * @param {unknown} loaded - The imported module.
   * @returns {unknown} The config, unchecked.
   */
  exported = (loaded: unknown): unknown => {
    if (typeof loaded !== "object" || loaded === null) {
      return null;
    }
    const name = EXPORTS.find((key) => key in loaded);
    if (typeof name !== "string") {
      return null;
    }
    return Reflect.get(loaded, name);
  },
  /**
   * The brand's logo and fonts made absolute, from the config file's folder.
   * @param {BrandFiles} brand - The config's brand.
   * @param {string} folder - The config file's folder.
   * @returns {BrandFiles} The brand, its files absolute.
   */
  anchoredBrand = (brand: BrandFiles, folder: string): BrandFiles => ({
    ...brand,
    ...(brand.fonts && { fonts: brand.fonts.map((font) => path.resolve(folder, font)) }),
    ...(typeof brand.logo === "string" && { logo: path.resolve(folder, brand.logo) }),
  }),
  /**
   * The config with its projects folder and brand files made absolute, from the config file's folder.
   * @param {QuentinConfig} config - The checked config.
   * @param {string} file - The config file's absolute path.
   * @returns {QuentinConfig} The config, `dir` and the brand's files absolute.
   */
  anchored = (config: QuentinConfig, file: string): QuentinConfig => ({
    ...config,
    brand: anchoredBrand(config.brand, path.dirname(file)),
    dir: path.resolve(path.dirname(file), config.dir ?? DEFAULT_DIR),
  }),
  /**
   * Imports a config file and takes the config it exports.
   * @param {string} file - The file's absolute path.
   * @returns {Promise<unknown>} What it exports as its config, unchecked.
   */
  importFile = async (file: string): Promise<unknown> => {
    const loaded: unknown = await import(pathToFileURL(file).href);
    return exported(loaded);
  },
  /**
   * Loads and checks a config file.
   * @param {string} file - The file, as given on the command line: what errors name.
   * @param {string} cwd - The folder it is relative to.
   * @returns {Promise<QuentinConfig>} The config.
   */
  loadConfig = async (file: string, cwd: string): Promise<QuentinConfig> => {
    const absolute = path.resolve(cwd, file),
      found = await exists(absolute);
    if (!found) {
      throw new Error(`There's no config at ${file}: create quentin.config.ts, or name yours with --config <file>.`);
    }
    return anchored(configFrom(await importFile(absolute), file), absolute);
  };

export { loadConfig };
