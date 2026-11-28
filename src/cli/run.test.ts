import { describe, expect, it, onTestFinished } from "vitest";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { encodePng } from "#core/png";
import { openProject } from "#core/project";
import os from "node:os";
import path from "node:path";
import { run } from "#cli/run";

/** What one run of the command line printed, and how it exited. */
interface Ran {
  code: number;
  err: string;
  out: string;
}

const FIXTURE = path.join(import.meta.dirname, "..", "core", "quentin.fixture.ts"),
  PHONE_STAGE = path.join(import.meta.dirname, "..", "presets", "phone-stage.ts"),
  /**
   * A folder holding a quentin.config.ts built from the API tests' fixture: the fake surface,
   * the plain preset, projects in ./projects. Removed when the test finishes.
   * @param {string} overrides - What this test adds to the config, as source.
   * @returns {Promise<string>} The folder.
   */
  project = async (overrides = "{}"): Promise<string> => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "quentin-cli-"));
    onTestFinished(async () => {
      await rm(dir, { force: true, recursive: true });
    });
    await writeFile(
      path.join(dir, "quentin.config.ts"),
      `import { captionsRenderer, configIn, keepingSink } from ${JSON.stringify(FIXTURE)};\n\nexport default configIn("projects", ${overrides});\n`,
    );
    return dir;
  },
  /**
   * A project whose config gives the brand a logo and a font in look/, beside it, and uses the
   * phone stage, which puts the logo on the film.
   * @returns {Promise<{ dir: string; logo: Uint8Array }>} The folder, and the logo's bytes.
   */
  brandedProject = async (): Promise<{ dir: string; logo: Uint8Array }> => {
    const dir = await project(),
      logo = await encodePng({ format: "grey", height: 10, pixels: new Uint8Array(200), width: 20 }),
      brand = '{ brand: { fonts: ["look/brand.ttf"], logo: "look/logo.png", name: "Acme" }, preset: phoneStage() }';
    await mkdir(path.join(dir, "look"));
    await Promise.all([writeFile(path.join(dir, "look", "logo.png"), logo), writeFile(path.join(dir, "look", "brand.ttf"), "font")]);
    await writeFile(
      path.join(dir, "quentin.config.ts"),
      `import { configIn } from ${JSON.stringify(FIXTURE)};\nimport { phoneStage } from ${JSON.stringify(PHONE_STAGE)};\n\nexport default configIn("projects", ${brand});\n`,
    );
    return { dir, logo };
  },
  /**
   * The brand files the saved composition uses: its fonts, and its image overlays (the logo).
   * @param {string} dir - The folder the config is in.
   * @returns {Promise<{ fonts: string[]; images: string[] }>} Their paths in the project's store.
   */
  brandAssets = async (dir: string): Promise<{ fonts: string[]; images: string[] }> => {
    const built = await openProject(path.join(dir, "projects"), "add-customer").readComposition(),
      images = built?.overlays.filter((overlay) => overlay.kind === "image") ?? [];
    return { fonts: (built?.fonts ?? []).map((font) => font.path), images: images.map((overlay) => overlay.asset.path) };
  },
  /**
   * Runs the command line in a folder.
   * @param {string} dir - The folder it runs in.
   * @param {string[]} argv - The arguments after `quentin`.
   * @returns {Promise<Ran>} What it printed and its exit code.
   */
  quentin = async (dir: string, argv: string[]): Promise<Ran> => {
    const out: string[] = [],
      err: string[] = [],
      code = await run(argv, {
        cwd: dir,
        err: (text) => {
          err.push(text);
        },
        out: (text) => {
          out.push(text);
        },
      });
    return { code, err: err.join(""), out: out.join("") };
  };

describe("the quentin command", () => {
  it("prints the help and exits cleanly", async () => {
    expect.assertions(2);
    const ran = await quentin(os.tmpdir(), ["--help"]);
    expect(ran.code).toBe(0);
    expect(ran.out).toMatch(/^Quentin drives your product/u);
  }, 5000);

  it("lists the config's scenarios, id then title", async () => {
    expect.assertions(1);
    await expect(quentin(await project(), ["list"])).resolves.toStrictEqual({
      code: 0,
      err: "",
      out: "add-customer        Add a customer\nadd-customer-agent  Add a customer, by itself\n",
    });
  }, 10_000);

  it("records into the projects folder beside the config, then checks what it saved", async () => {
    expect.assertions(4);
    const dir = await project(),
      recorded = await quentin(dir, ["record", "add-customer"]),
      checked = await quentin(dir, ["check", "add-customer"]);
    expect(recorded.code).toBe(0);
    expect(recorded.out).toMatch(/^Recording "add-customer" from \/customers\n/u);
    expect(recorded.out).toMatch(/\nRecorded "add-customer": 3 actions, reached the outcome\.\nWrote:\n {2}projects\/add-customer\/timeline\.json\n$/u);
    expect(checked).toStrictEqual({ code: 0, err: "", out: '"add-customer"\'s saved files are sound.\n' });
  }, 10_000);

  it("films with the formats asked for and publishes to the only sink", async () => {
    expect.assertions(3);
    const dir = await project('{ renderers: [captionsRenderer()], sinks: { team: keepingSink([]) } }'),
      filmed = await quentin(dir, ["film", "add-customer", "--format", "txt"]),
      published = await quentin(dir, ["publish", "add-customer"]);
    expect(filmed.code).toBe(0);
    expect(filmed.out).toMatch(/\nRendering txt\nWrote:\n {2}projects\/add-customer\/renders\/add-customer\.txt\n$/u);
    expect(published).toStrictEqual({ code: 0, err: "", out: 'Publishing txt to team\nPublished "add-customer": https://films.example/add-customer\n' });
  }, 10_000);
});

describe("the quentin command's brand", () => {
  it("reads the brand's logo and fonts from beside the config, wherever it runs, and builds with them", async () => {
    expect.assertions(3);
    const { dir, logo } = await brandedProject(),
      config = ["--config", path.join(path.basename(dir), "quentin.config.ts")],
      ran = [await quentin(path.dirname(dir), ["record", "add-customer", ...config]), await quentin(path.dirname(dir), ["build", "add-customer", ...config])],
      saved = path.join(dir, "projects", "add-customer", "brand"),
      copies = [readFile(path.join(saved, "logo.png")), readFile(path.join(saved, "fonts", "0-brand.ttf"), "utf8")];
    expect(ran.map(({ code }) => code)).toStrictEqual([0, 0]);
    await expect(brandAssets(dir)).resolves.toStrictEqual({ fonts: ["brand/fonts/0-brand.ttf"], images: ["brand/logo.png"] });
    await expect(Promise.all(copies)).resolves.toStrictEqual([Buffer.from(logo), "font"]);
  }, 10_000);
});

describe("the quentin command's errors", () => {
  it("exits with 1 and one sentence when there is no config", async () => {
    expect.assertions(1);
    await expect(quentin(os.tmpdir(), ["list", "--config", "missing.config.ts"])).resolves.toStrictEqual({
      code: 1,
      err: "There's no config at missing.config.ts: create quentin.config.ts, or name yours with --config <file>.\n",
      out: "",
    });
  }, 5000);

  it("names what a config is missing", async () => {
    expect.assertions(1);
    await expect(quentin(await project("{ director: undefined }"), ["list"])).resolves.toStrictEqual({
      code: 1,
      err: "quentin.config.ts: The config needs director, such as director: noModel() or writerDirector(anthropic(...)).\n",
      out: "",
    });
  }, 10_000);

  it("asks for a scenario, naming one, and says to record before building", async () => {
    expect.assertions(2);
    const dir = await project();
    await expect(quentin(dir, ["film"])).resolves.toStrictEqual({ code: 1, err: "Name the scenario to film, such as quentin film add-customer.\n", out: "" });
    await expect(quentin(dir, ["build", "add-customer"])).resolves.toStrictEqual({
      code: 1,
      err: '"add-customer" hasn\'t been recorded yet: run quentin record add-customer first.\n',
      out: "",
    });
  }, 10_000);

  it("fails a recording that didn't reach its outcome, saying where its timeline is", async () => {
    expect.assertions(2);
    const ran = await quentin(await project(), ["record", "add-customer-agent"]);
    expect(ran.code).toBe(1);
    expect(ran.err).toBe('"add-customer-agent" didn\'t reach its outcome; what it did is saved in projects/add-customer-agent/timeline.json.\n');
  }, 10_000);

  it("refuses a command line it can't read before loading any config", async () => {
    expect.assertions(1);
    await expect(quentin(os.tmpdir(), ["flim"])).resolves.toStrictEqual({
      code: 1,
      err: '"flim" isn\'t a command: use film, record, build, render, replay, publish, check or list.\n',
      out: "",
    });
  }, 5000);
});
