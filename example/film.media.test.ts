import { describe, expect, it, onTestFinished, vi } from "vitest";
import { readFile, stat } from "node:fs/promises";
import type { ScenarioStep } from "#formats/scenario";
import type { Timeline } from "#formats/timeline";
import { actionsOf } from "#formats/events";
import path from "node:path";
import { quentin } from "#core/quentin";
import { run } from "#core/exec";
import { serveExample } from "./serve";
import { tempDir } from "#core/temp.fixture";

/** What filming the scripted scenario made, as plain facts. One film is shared by the tests. */
interface Filmed {
  /** Whether each action in the saved timeline worked, in order. */
  actions: boolean[];
  chapters: number;
  /** The captions' cue texts, in order. */
  cues: string[];
  formats: string[];
  /** The scenario's `say` lines, in order. */
  said: string[];
  seconds: number;
  /** How many outputs are empty files. */
  empty: number;
  steps: number;
  streams: string[];
}

const runs = new Map<string, Promise<Filmed>>(),
  /**
   * The example app, served for one test and stopped when it finishes.
   * @returns {Promise<string>} The app's address.
   */
  served = async (): Promise<string> => {
    const app = await serveExample();
    onTestFinished(async () => {
      await app.close();
    });
    return app.url;
  },
  /**
   * How many bytes a file holds.
   * @param {string} file - The file.
   * @returns {Promise<number>} Its size.
   */
  sizeOf = async (file: string): Promise<number> => {
    const { size } = await stat(file);
    return size;
  },
  /**
   * The kinds of stream in a video file and how long it plays, as ffprobe reads them.
   * @param {string} file - The file.
   * @returns {Promise<{ seconds: number; streams: string[] }>} Its stream kinds, sorted, and its length.
   */
  probe = async (file: string): Promise<{ seconds: number; streams: string[] }> => {
    const stdout = await run("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type:format=duration", "-of", "default=noprint_wrappers=1", file]),
      fields = stdout.trim().split("\n").map((line) => line.split("="));
    return {
      seconds: Number(fields.find(([key]) => key === "duration")?.[1]),
      streams: fields.filter(([key]) => key === "codec_type").map(([, kind]) => kind ?? "").toSorted(),
    };
  },
  /**
   * How many chapters a video file has.
   * @param {string} file - The file.
   * @returns {Promise<number>} The count.
   */
  chaptersIn = async (file: string): Promise<number> => {
    const stdout = await run("ffprobe", ["-v", "error", "-show_chapters", "-of", "csv=p=0", file]);
    return stdout.split("\n").filter((line) => line.trim() !== "").length;
  },
  /**
   * The text of one WebVTT cue block: the lines after its timing, joined by a space.
   * @param {string} block - The block.
   * @returns {string} Its text.
   */
  cueText = (block: string): string => {
    const lines = block.split("\n"),
      timing = lines.findIndex((line) => line.includes("-->"));
    return lines.slice(timing + 1).join(" ");
  },
  /**
   * The text of each cue in a WebVTT file, in order.
   * @param {string} file - The file.
   * @returns {Promise<string[]>} The cues' texts.
   */
  cuesIn = async (file: string): Promise<string[]> => {
    const text = await readFile(file, "utf8");
    return text
      .trim()
      .split(/\n\s*\n/u)
      .filter((block) => block.includes("-->"))
      .map((block) => cueText(block));
  },
  /**
   * Whether each action in a saved timeline worked.
   * @param {string} file - The timeline.json.
   * @returns {Promise<boolean[]>} One per action, in order.
   */
  actionsIn = async (file: string): Promise<boolean[]> => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Quentin wrote this file from a checked Timeline.
    const timeline = JSON.parse(await readFile(file, "utf8")) as Timeline;
    return actionsOf(timeline).map((event) => event.ok);
  },
  /**
   * The lines a scenario's steps say, in order.
   * @param {ScenarioStep[]} steps - The steps.
   * @returns {string[]} Each `say`.
   */
  saysOf = (steps: ScenarioStep[]): string[] =>
    steps.flatMap((step) => {
      if ("say" in step && typeof step.say === "string") {
        return [step.say];
      }
      return [];
    }),
  /**
   * Reads what a film left in its project.
   * @param {string} project - The scenario's project folder.
   * @param {string[]} files - The outputs' files.
   * @returns {Promise<Omit<Filmed, "formats" | "said" | "steps">>} The facts.
   */
  factsIn = async (project: string, files: string[]): Promise<Omit<Filmed, "formats" | "said" | "steps">> => {
    const film = path.join(project, "renders", "add-customer.mp4"),
      [sizes, video, actions, cues, chapters] = await Promise.all([
        Promise.all(
          files.map(async (file) => {
            const size = await sizeOf(file);
            return size;
          }),
        ),
        probe(film),
        actionsIn(path.join(project, "timeline.json")),
        cuesIn(path.join(project, "renders", "add-customer.vtt")),
        chaptersIn(film),
      ]);
    return { actions, chapters, cues, empty: sizes.filter((size) => size === 0).length, ...video };
  },
  /**
   * Films the scripted scenario with the example's own config, never a paid model.
   * @returns {Promise<Filmed>} What it made.
   */
  filmExample = async (): Promise<Filmed> => {
    vi.stubEnv("QUENTIN_EXAMPLE_URL", await served());
    // Never a paid model from a test: without a key the example drives with no model.
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    try {
      const { default: config } = await import("./quentin.config"),
        dir = await tempDir(),
        outputs = await quentin({ ...config, dir }).film("add-customer"),
        steps = config.scenarios.find((scenario) => scenario.id === "add-customer")?.steps ?? [],
        facts = await factsIn(path.join(dir, "add-customer"), outputs.map(({ asset }) => path.join(dir, "add-customer", asset.path)));
      return { ...facts, formats: outputs.map(({ format }) => format), said: saysOf(steps), steps: steps.length };
    } finally {
      vi.unstubAllEnvs();
    }
  },
  /**
   * Keeps the film being made, so later tests read the same one.
   * @param {Promise<Filmed>} making - The film.
   * @returns {Promise<Filmed>} The same film.
   */
  remember = async (making: Promise<Filmed>): Promise<Filmed> => {
    runs.set("add-customer", making);
    const facts = await making;
    return facts;
  },
  /**
   * The one film every test reads: the first to ask makes it.
   * @returns {Promise<Filmed>} What it made.
   */
  filmed = async (): Promise<Filmed> => {
    const facts = await (runs.get("add-customer") ?? remember(filmExample()));
    return facts;
  };

describe("the example", () => {
  it("films the scripted scenario: an mp4 with picture and voice, captions and a guide", async () => {
    expect.assertions(4);
    const film = await filmed();
    expect(film.formats).toStrictEqual(["mp4", "vtt", "md"]);
    expect(film.empty).toBe(0);
    // The data stream is the chapters.
    expect(film.streams).toStrictEqual(["audio", "data", "video"]);
    expect(film.seconds).toBeGreaterThan(3);
  }, 300_000);

  it("keeps the whole run: every step worked, the captions say each line, a chapter per step", async () => {
    expect.assertions(4);
    const film = await filmed();
    expect(film.steps).toBe(4);
    // A run stuck after its first step, or one that recorded a failed step, fails here.
    expect(film.actions).toStrictEqual(Array.from({ length: film.steps }, () => true));
    expect(film.cues).toStrictEqual(film.said);
    expect(film.chapters).toBe(film.steps);
  }, 300_000);
});
