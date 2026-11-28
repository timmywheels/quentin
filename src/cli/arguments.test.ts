import { HELP, parseArguments } from "#cli/arguments";
import { describe, expect, it } from "vitest";

describe(parseArguments, () => {
  it("reads a command and its scenario, with the default config", () => {
    expect.assertions(1);
    expect(parseArguments(["film", "add-customer"])).toStrictEqual({ command: "film", config: "quentin.config.ts", formats: null, id: "add-customer", to: null });
  }, 1000);

  it("reads --config, a comma list of formats and a sink", () => {
    expect.assertions(2);
    expect(parseArguments(["render", "add-customer", "--format", "mp4, vtt,", "--config", "films.config.ts"])).toStrictEqual({
      command: "render",
      config: "films.config.ts",
      formats: ["mp4", "vtt"],
      id: "add-customer",
      to: null,
    });
    expect(parseArguments(["publish", "add-customer", "--to", "slack"])).toStrictEqual({ command: "publish", config: "quentin.config.ts", formats: null, id: "add-customer", to: "slack" });
  }, 1000);

  it("leaves the scenario out when none is given, for the command to ask for", () => {
    expect.assertions(1);
    expect(parseArguments(["record"])).toStrictEqual({ command: "record", config: "quentin.config.ts", formats: null, id: null, to: null });
  }, 1000);

  it("asks for the help with --help, -h, or nothing at all", () => {
    expect.assertions(3);
    expect(parseArguments(["--help"])).toBe("help");
    expect(parseArguments(["film", "-h"])).toBe("help");
    expect(parseArguments([])).toBe("help");
  }, 1000);

  it("lists every command and option in the help", () => {
    expect.assertions(1);
    expect(["film", "record", "build", "render", "replay", "publish", "check", "list", "--config", "--format", "--to"].filter((word) => !HELP.includes(word))).toStrictEqual([]);
  }, 1000);
});

describe("parseArguments' errors", () => {
  it("names the commands when the first word isn't one", () => {
    expect.assertions(1);
    expect(() => parseArguments(["flim", "add-customer"])).toThrow('"flim" isn\'t a command: use film, record, build, render, replay, publish, check or list.');
  }, 1000);

  it("refuses an option it doesn't know, and one given no value", () => {
    expect.assertions(2);
    expect(() => parseArguments(["film", "add-customer", "--formats", "mp4"])).toThrow("There's no --formats option: run quentin --help to see them.");
    expect(() => parseArguments(["film", "add-customer", "--config"])).toThrow("--config needs a value, such as --config quentin.config.ts.");
  }, 1000);

  it("says a switch takes no value when given one, rather than asking for one", () => {
    expect.assertions(1);
    expect(() => parseArguments(["film", "add-customer", "--help=1"])).toThrow("--help takes no value.");
  }, 1000);

  it("refuses an option the command doesn't use, rather than ignoring it", () => {
    expect.assertions(2);
    expect(() => parseArguments(["build", "add-customer", "--format", "mp4"])).toThrow("build doesn't take --format.");
    expect(() => parseArguments(["film", "add-customer", "--to", "slack"])).toThrow("film doesn't take --to.");
  }, 1000);

  it("refuses an empty format list", () => {
    expect.assertions(1);
    expect(() => parseArguments(["render", "add-customer", "--format", " , "])).toThrow("--format needs at least one format, such as --format mp4,vtt.");
  }, 1000);

  it("takes one scenario at a time, and none for list", () => {
    expect.assertions(2);
    expect(() => parseArguments(["film", "add-customer", "add-customer-agent"])).toThrow("film takes one scenario at a time: quentin film <id>.");
    expect(() => parseArguments(["list", "add-customer"])).toThrow("list takes no scenario: run quentin list.");
  }, 1000);
});
