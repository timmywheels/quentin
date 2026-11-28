/**
 * Finding what a command names in the config: a scenario, its surface, a sink, the renderer
 * for a format. Each lookup that fails says what the config has and what to add, so a typo
 * on the command line is fixed without opening the docs.
 */
import type { Renderer, Sink, Surface } from "#contracts/plugins";
import type { QuentinConfig } from "#core/config";
import type { Scenario } from "#formats/scenario";

/** A format to render, and the renderer that makes it. */
interface Job {
  format: string;
  renderer: Renderer;
}

const NONE = 0,
  /**
   * What a config has of something, for an error that names the choices.
   * @param {string[]} names - The names it has.
   * @param {string} where - The config field they are under.
   * @returns {string} "has a, b" or "has no <where> yet: add one under <where>".
   */
  choices = (names: string[], where: string): string => {
    if (names.length === NONE) {
      return `has no ${where} yet: add one under ${where}`;
    }
    return `has ${names.join(", ")}`;
  },
  /**
   * The renderer that makes a format: the first in the config that lists it.
   * @param {QuentinConfig} config - The config.
   * @param {string} format - The format, such as "mp4".
   * @returns {Job} The format and its renderer.
   */
  jobFor = (config: QuentinConfig, format: string): Job => {
    const renderer = config.renderers.find(({ formats }) => formats.includes(format));
    if (!renderer) {
      throw new Error(`Nothing in renderers makes "${format}": add a renderer that does, or leave ${format} out of formats.`);
    }
    return { format, renderer };
  },
  /**
   * The scenario with an id.
   * @param {QuentinConfig} config - The config.
   * @param {string} id - The scenario's id.
   * @returns {Scenario} The scenario.
   */
  scenarioOf = (config: QuentinConfig, id: string): Scenario => {
    const found = config.scenarios.find((scenario) => scenario.id === id);
    if (!found) {
      throw new Error(`There's no scenario "${id}": the config ${choices(
        config.scenarios.map((scenario) => scenario.id),
        "scenarios",
      )}.`);
    }
    return found;
  },
  /**
   * The sink with a name.
   * @param {QuentinConfig} config - The config.
   * @param {string} name - The sink's name.
   * @returns {Sink} The sink.
   */
  sinkOf = (config: QuentinConfig, name: string): Sink => {
    const sinks = config.sinks ?? {},
      found = sinks[name];
    if (!found) {
      throw new Error(`There's no sink "${name}": the config ${choices(Object.keys(sinks), "sinks")}.`);
    }
    return found;
  },
  /**
   * A fresh surface for a scenario, from the factory its `surface` names.
   * @param {QuentinConfig} config - The config.
   * @param {Scenario} scenario - The scenario.
   * @returns {Surface} The surface, not yet open.
   */
  surfaceFor = (config: QuentinConfig, scenario: Scenario): Surface => {
    const make = config.surfaces[scenario.surface];
    // Own keys only: a scenario on "constructor" must not find Object's.
    if (!make || !Object.hasOwn(config.surfaces, scenario.surface)) {
      throw new Error(`Scenario "${scenario.id}" films on "${scenario.surface}", which isn't in surfaces: add it there.`);
    }
    return make();
  };

export { jobFor, scenarioOf, sinkOf, surfaceFor };
export type { Job };
