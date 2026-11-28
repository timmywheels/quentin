/**
 * What the look passes' tests share: the add-customer example as the cut pass leaves it,
 * and a context whose store lives in a folder of its own for as long as a test needs it.
 */
import type { Brand, Build, Pass, PassContext, Preset } from "#contracts/plugins";
import { composition, script, timeline } from "#formats/examples/add-customer";
import { mkdtemp, rm } from "node:fs/promises";
import type { Composition } from "#formats/composition";
import type { Judge } from "#contracts/models";
import type { Timeline } from "#formats/timeline";
import { build as buildFilm } from "#core/build";
import { folderStore } from "#core/store";
import path from "node:path";
import { tmpdir } from "node:os";

/** A context, and what was logged through it. */
interface Bench {
  context: PassContext;
  logged: string[];
}

/** What a test may change about the context. */
interface BenchOptions {
  brand?: Brand;
  judge?: Judge;
}

/* The example's composition as the cut pass leaves it: no cursor, no overlays. */
const cutFilm: Composition = { ...composition, cursor: [], overlays: [] },
  cutBuild: Build = { composition: cutFilm, script, timeline },
  /**
   * Runs a test body with a context whose store is a fresh folder, removed afterwards.
   * @param {(bench: Bench) => Promise<Result>} body - The test body.
   * @param {BenchOptions} [options] - The brand and judge; default a brand with no logo, no judge.
   * @returns {Promise<Result>} What the body returned.
   */
  onBench = async <Result>(body: (bench: Bench) => Promise<Result>, options: BenchOptions = {}): Promise<Result> => {
    const folder = await mkdtemp(path.join(tmpdir(), "quentin-look-")),
      logged: string[] = [],
      context: PassContext = {
        audience: "external",
        brand: options.brand ?? { name: "Example" },
        log: (message) => {
          logged.push(message);
        },
        store: folderStore(folder),
        ...(options.judge && { judge: options.judge }),
      };
    try {
      return await body({ context, logged });
    } finally {
      await rm(folder, { force: true, recursive: true });
    }
  },
  /**
   * Runs one pass on a build.
   * @param {Pass} pass - The pass.
   * @param {Build} [build] - The build; default the cut example.
   * @param {BenchOptions} [options] - The brand and judge.
   * @returns {Promise<Build>} The build the pass returned.
   */
  runPass = async (pass: Pass, build: Build = cutBuild, options: BenchOptions = {}): Promise<Build> => {
    const made = await onBench(async ({ context }) => {
      const ran = await pass.run(build, context);
      return ran;
    }, options);
    return made;
  },
  /**
   * The overlays a pass adds to a build.
   * @param {Pass} pass - The pass.
   * @param {Build} [build] - The build; default the cut example.
   * @param {BenchOptions} [options] - The brand and judge.
   * @returns {Promise<Composition["overlays"]>} Its overlays.
   */
  overlaysOf = async (pass: Pass, build: Build = cutBuild, options: BenchOptions = {}): Promise<Composition["overlays"]> => {
    const made = await runPass(pass, build, options);
    return made.composition?.overlays ?? [];
  },
  /**
   * Whether a film's captions sit clear of its footage: the caption style has a box, and the
   * box shares no pixel with the footage's rect.
   * @param {Composition} made - The composition.
   * @returns {boolean} True when no caption can cover the app.
   */
  captionClear = (made: Composition): boolean => {
    const box = made.styles.caption?.box,
      footage = made.footage.rect;
    if (!box) {
      return false;
    }
    return box.left >= footage.left + footage.width || footage.left >= box.left + box.width || box.top >= footage.top + footage.height || footage.top >= box.top + box.height;
  },
  /**
   * Builds a timeline with a preset's passes, the way a film is built: no writer and no
   * voice, so the narration is the example script's locked line.
   * @param {Preset} preset - The preset.
   * @param {Timeline} [recorded] - The timeline; default the example's.
   * @returns {Promise<Composition>} The composition.
   */
  filmed = async (preset: Preset, recorded: Timeline = timeline): Promise<Composition> => {
    const made = await onBench(async ({ context }) => {
      const built = await buildFilm({ context, passes: preset.passes, script, timeline: recorded });
      return built;
    });
    if (!made.composition) {
      throw new Error(`The ${preset.name} preset made no composition.`);
    }
    return made.composition;
  };

export { captionClear, cutBuild, cutFilm, filmed, onBench, overlaysOf, runPass };
export type { Bench, BenchOptions };
