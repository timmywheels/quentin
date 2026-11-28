import { checkConfig, configFrom, defineConfig } from "#core/config";
import { describe, expect, it } from "vitest";
import { configIn } from "#core/quentin.fixture";
import { fakeJudge } from "#core/run-fixture";

describe(checkConfig, () => {
  it("finds nothing wrong with a sound config, which defineConfig returns as it is", () => {
    expect.assertions(2);
    const config = configIn("projects");
    expect(checkConfig(config)).toStrictEqual([]);
    expect(defineConfig(config)).toBe(config);
  }, 1000);

  it("names each missing part with an example of it", () => {
    expect.assertions(1);
    expect(checkConfig({ brand: { name: "Acme" }, renderers: [], scenarios: [] })).toStrictEqual([
      "The config needs director, such as director: noModel() or writerDirector(anthropic(...)).",
      "The config needs preset, such as preset: plain().",
      "The config needs surfaces, such as surfaces: { browser: () => browser() }.",
    ]);
  }, 1000);

  it("says how to export a config when the file exports something else", () => {
    expect.assertions(2);
    expect(checkConfig(null)).toStrictEqual(["The config file must export its config: export default defineConfig({ ... })."]);
    expect(checkConfig([])).toStrictEqual(["The config file must export its config: export default defineConfig({ ... })."]);
  }, 1000);

  it("finds a scenario id used twice and a surface the config doesn't have", () => {
    expect.assertions(1);
    const config = configIn("projects");
    expect(checkConfig({ ...config, scenarios: [...config.scenarios, { ...config.scenarios[0], surface: "phone" }] })).toStrictEqual([
      'Two scenarios are called "add-customer": give each its own id.',
      'Scenario "add-customer" films on "phone", which isn\'t in surfaces: add it there.',
    ]);
  }, 1000);
});

describe("checkConfig: things that look right but aren't", () => {
  it("refuses a scenario id that isn't a plain folder name, so no project lands outside the projects folder", () => {
    expect.assertions(1);
    const config = configIn("projects"),
      [first] = config.scenarios,
      scenarios = [{ ...first, id: "../x" }, { ...first, id: "." }, { ...first, id: ".." }, { ...first, id: "a/b" }, { ...first, id: ".hidden" }, { ...first, id: "add-customer_2.v1" }];
    expect(checkConfig({ ...config, scenarios })).toStrictEqual(
      ["../x", ".", "..", "a/b", ".hidden"].map((id) => `Scenario id "${id}" names its project folder, so it must be letters, digits, dots, dashes and underscores, starting with a letter or digit.`),
    );
  }, 1000);

  it("refuses a director that can't decide, such as a model given where a director goes", () => {
    expect.assertions(1);
    expect(checkConfig({ ...configIn("projects"), director: fakeJudge(() => ({})) })).toStrictEqual(["The config needs director, such as director: noModel() or writerDirector(anthropic(...))."]);
  }, 1000);

  it("refuses a surface given as a surface rather than a function that makes one, and a surface named like a built-in", () => {
    expect.assertions(1);
    const config = configIn("projects"),
      [first] = config.scenarios;
    expect(checkConfig({ ...config, scenarios: [{ ...first, surface: "constructor" }], surfaces: { ...config.surfaces, browser: { kind: "browser" } } })).toStrictEqual([
      'Surface "browser" must be a function that makes one, such as surfaces: { browser: () => browser() }.',
      'Scenario "add-customer" films on "constructor", which isn\'t in surfaces: add it there.',
    ]);
  }, 1000);
});

describe(configFrom, () => {
  it("returns a sound config and refuses another with its first problem, naming the file", () => {
    expect.assertions(2);
    const config = configIn("projects");
    expect(configFrom(config, "quentin.config.ts")).toBe(config);
    expect(() => configFrom({ ...config, director: null }, "quentin.config.ts")).toThrow("quentin.config.ts: The config needs director, such as director: noModel() or writerDirector(anthropic(...)).");
  }, 1000);
});
