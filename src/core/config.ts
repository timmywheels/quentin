/**
 * The config: everything Quentin films with, in one object. The scenarios say what to do;
 * the surfaces, director and models say how; the preset, renderers and sinks say what to make
 * of it and where it goes. `quentin.config.ts` exports one, written with `defineConfig`.
 */
import type { Director, Middleware, Preset, Renderer, Sink, Surface, Voice } from "#contracts/plugins";
import type { Judge, Writer } from "#contracts/models";
import { fieldsOf, isRecord } from "#core/json";
import type { Scenario } from "#formats/scenario";

/**
 * The brand as a config gives it: the logo and fonts as files. From the CLI, a relative path is
 * from the config file's folder. Each build copies them into the scenario's project.
 */
interface BrandFiles {
  /** Font files the text styles may name. */
  fonts?: string[];
  /** The logo, a PNG. */
  logo?: string;
  name: string;
}

interface QuentinConfig {
  /** Who the films are for: "external" (customers, the default) or "internal" (the team). */
  audience?: "external" | "internal";
  brand: BrandFiles;
  /** Drives goal steps. `noModel()` when every scenario is scripted. */
  director: Director;
  /** Where projects live. Default ".quentin"; from the CLI, relative to the config file. */
  dir?: string;
  /** What `render` and `film` make. Default mp4, vtt and md. */
  formats?: string[];
  /** Checks each run's outcome once its steps end. */
  judge?: Judge;
  /** Wraps every decision and action of a recording, outermost first. */
  middleware?: Middleware[];
  preset: Preset;
  renderers: Renderer[];
  scenarios: Scenario[];
  /** Where `publish` sends films, by the name `--to` uses. */
  sinks?: Record<string, Sink>;
  /** Makes a fresh surface for each run, by the name a scenario's `surface` uses. */
  surfaces: Record<string, () => Surface>;
  /** Says the narration. Without one, the films are captioned but silent. */
  voice?: Voice;
  /** Drafts the narration lines nobody wrote. */
  writer?: Writer;
}

/** What a required field must hold: a list, an object, or a director (an object that decides). */
type Kind = "array" | "director" | "object";

/** The parts every config must have, and what each one is, to name in an error. */
const REQUIRED: readonly { kind: Kind; name: keyof QuentinConfig; such: string }[] = [
    { kind: "object", name: "brand", such: 'brand: { name: "Your product" }' },
    { kind: "director", name: "director", such: "director: noModel() or writerDirector(anthropic(...))" },
    { kind: "object", name: "preset", such: "preset: plain()" },
    { kind: "array", name: "renderers", such: "renderers: [ffmpeg(), vtt(), guide()]" },
    { kind: "array", name: "scenarios", such: "scenarios: [addCustomer]" },
    { kind: "object", name: "surfaces", such: "surfaces: { browser: () => browser() }" },
  ],
  NONE = 0,
  /* A scenario's id names its project folder, so it may only be a plain folder name: never one that climbs out of the projects folder. */
  FOLDER_NAME = /^[a-z0-9][a-z0-9._-]*$/iu,
  /**
   * Types a config, so an editor checks it and completes its fields. It returns it unchanged.
   * @param {QuentinConfig} config - The config.
   * @returns {QuentinConfig} The same config.
   */
  defineConfig = (config: QuentinConfig): QuentinConfig => config,
  /**
   * Whether a field holds the kind of value it should.
   * @param {unknown} value - The field's value.
   * @param {Kind} kind - What it should be.
   * @returns {boolean} True when it is.
   */
  isKind = (value: unknown, kind: Kind): boolean => {
    if (kind === "array") {
      return Array.isArray(value);
    }
    if (kind === "director") {
      return isRecord(value) && typeof value.decide === "function";
    }
    return isRecord(value);
  },
  /**
   * Surfaces given as a surface rather than as a function that makes one: each run needs a fresh one.
   * @param {Record<string, unknown>} surfaces - The config's surfaces.
   * @returns {string[]} One problem per surface that isn't a function.
   */
  surfaceProblems = (surfaces: Record<string, unknown>): string[] =>
    Object.entries(surfaces)
      .filter(([, make]) => typeof make !== "function")
      .map(([name]) => `Surface "${name}" must be a function that makes one, such as surfaces: { ${name}: () => browser() }.`),
  /**
   * The required fields a config is missing, or has as the wrong kind of value.
   * @param {Record<string, unknown>} config - The loaded config.
   * @returns {string[]} One problem per field.
   */
  missingProblems = (config: Record<string, unknown>): string[] =>
    REQUIRED.filter(({ kind, name }) => !isKind(config[name], kind)).map(({ name, such }) => `The config needs ${name}, such as ${such}.`),
  /**
   * Scenario ids that aren't a plain folder name, such as "../x", which would put a project outside the projects folder.
   * @param {QuentinConfig} config - A config with all its required fields.
   * @returns {string[]} One problem per such id.
   */
  idProblems = (config: QuentinConfig): string[] =>
    config.scenarios
      .filter((scenario) => typeof scenario.id !== "string" || !FOLDER_NAME.test(scenario.id))
      .map((scenario) => `Scenario id "${scenario.id}" names its project folder, so it must be letters, digits, dots, dashes and underscores, starting with a letter or digit.`),
  /**
   * Scenario ids that aren't a plain folder name or are used twice, and scenarios naming a surface the config doesn't have.
   * @param {QuentinConfig} config - A config with all its required fields.
   * @returns {string[]} One problem per clash or missing surface.
   */
  scenarioProblems = (config: QuentinConfig): string[] => {
    const seen = new Set<string>(),
      problems: string[] = [];
    for (const scenario of config.scenarios) {
      if (seen.has(scenario.id)) {
        problems.push(`Two scenarios are called "${scenario.id}": give each its own id.`);
      }
      if (!Object.hasOwn(config.surfaces, scenario.surface)) {
        problems.push(`Scenario "${scenario.id}" films on "${scenario.surface}", which isn't in surfaces: add it there.`);
      }
      seen.add(scenario.id);
    }
    return [...idProblems(config), ...problems];
  },
  /**
   * Checks a loaded config, which no type-checker has seen: its required fields are there, each
   * scenario id is a plain folder name used once, and every surface a scenario names is configured.
   * @param {unknown} value - What the config file exported.
   * @returns {string[]} The problems found, in plain words; empty when the config is sound.
   */
  checkConfig = (value: unknown): string[] => {
    if (!isRecord(value)) {
      return ["The config file must export its config: export default defineConfig({ ... })."];
    }
    const missing = missingProblems(value);
    if (missing.length > NONE) {
      return missing;
    }
    // Every required field was just checked, so the rest of the config is read as written.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- checkConfig is the guard that makes this true.
return [...surfaceProblems(fieldsOf(value.surfaces)), ...scenarioProblems(value as unknown as QuentinConfig)];
  },
  /**
   * Whether a loaded value is a sound config.
   * @param {unknown} value - What the config file exported.
   * @returns {boolean} True when `checkConfig` finds nothing wrong.
   */
  isConfig = (value: unknown): value is QuentinConfig => checkConfig(value).length === NONE,
  /**
   * A loaded value as a config, or the first thing wrong with it: fixed one at a time, each
   * error stays one sentence.
   * @param {unknown} value - What the config file exported.
   * @param {string} file - The config file, to name in the error.
   * @returns {QuentinConfig} The config.
   */
  configFrom = (value: unknown, file: string): QuentinConfig => {
    const [first] = checkConfig(value);
    if (typeof first === "string" || !isConfig(value)) {
      throw new Error(`${file}: ${first ?? "isn't a config."}`);
    }
    return value;
  };

export { checkConfig, configFrom, defineConfig };
export type { BrandFiles, QuentinConfig };
