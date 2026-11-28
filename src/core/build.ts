/**
 * The build engine: runs passes over a saved timeline, one after another, each handed the
 * build the last one returned. A pass whose inputs haven't changed is skipped, so changing
 * one line of narration re-runs the passes after narrate and nothing before it.
 */
import type { AssetRef, Timeline } from "#formats/timeline";
import type { Build, ContextPart, Pass, PassContext } from "#contracts/plugins";
import { access, mkdir, rename, writeFile } from "node:fs/promises";
import type { Composition } from "#formats/composition";
import type { Script } from "#formats/script";
import { checkComposition } from "#formats/validate";
import { hashJson } from "#core/hash";
import path from "node:path";
import { readText } from "#core/files";

/** Builds kept by key, so an unchanged pass costs nothing the second time. */
interface Cache {
  get: (key: string) => Promise<Build | null>;
  set: (key: string, build: Build) => Promise<void>;
}

interface BuildOptions {
  cache?: Cache;
  context: PassContext;
  passes: Pass[];
  /** The saved script, so its locked lines reach narrate. */
  script?: Script;
  timeline: Timeline;
}

/** One pass about to run, with the build it receives. */
interface Step {
  input: Build;
  pass: Pass;
}

const EVERY_PART: readonly ContextPart[] = ["audience", "brand.fonts", "brand.logo", "brand.name", "judge", "voice", "writer"],
  FIRST = 0,
  NEXT = 1,
  NONE = 0,
  /** How each part of the context a pass may read appears in its cache key: models by id. */
  PARTS: Readonly<Record<ContextPart, (context: PassContext) => unknown>> = {
    audience: (context) => context.audience,
    "brand.fonts": (context) => context.brand.fonts ?? null,
    "brand.logo": (context) => context.brand.logo ?? null,
    "brand.name": (context) => context.brand.name,
    judge: (context) => context.judge?.model ?? null,
    voice: (context) => context.voice?.id ?? null,
    writer: (context) => context.writer?.model ?? null,
  },
  /**
   * The files passes store that a composition points at: voice, images, the backdrop and the footage's mask.
   * @param {Composition | undefined} composition - The composition, when the build has one.
   * @returns {AssetRef[]} Those files.
   */
  compositionAssets = (composition: Composition | undefined): AssetRef[] => {
    if (!composition) {
      return [];
    }
    return [
      ...composition.audio.map((clip) => clip.asset),
      ...composition.overlays.flatMap((overlay) => {
        if (overlay.kind === "image") {
          return [overlay.asset];
        }
        return [];
      }),
      ...[composition.backdrop ?? null, composition.footage.mask ?? null].filter((asset) => asset !== null),
    ];
  },
  /**
   * What in the context can change a pass's output: only the parts it says it reads (all of
   * them when it doesn't say). The log and the store never can.
   * @param {Pass} pass - The pass.
   * @param {PassContext} context - The build's context.
   * @returns {Record<string, unknown>} The context's identity, for this pass.
   */
  identity = (pass: Pass, context: PassContext): Record<string, unknown> =>
    Object.fromEntries((pass.uses ?? EVERY_PART).map((part) => [part, PARTS[part](context)])),
  /**
   * A pass's cache key: its name, version and settings, the build it receives and the parts
   * of the context it reads.
   * @param {Step} step - The pass and the build it receives.
   * @param {PassContext} context - The build's context.
   * @returns {string} The key.
   */
  cacheKey = (step: Step, context: PassContext): string =>
    hashJson({
      context: identity(step.pass, context),
      input: step.input,
      pass: { name: step.pass.name, settings: step.pass.settings ?? null, version: step.pass.version },
    }),
  /**
   * Whether a value read back from the cache is a build.
   * @param {unknown} value - Parsed JSON.
   * @returns {boolean} True when it has a timeline, which every build does.
   */
  isBuild = (value: unknown): value is Build => typeof value === "object" && value !== null && "timeline" in value,
  /**
   * Parses a cached build, refusing a file that isn't one.
   * @param {string} file - Where it was read from, to name in the error.
   * @param {string} text - The file's text.
   * @returns {Build} The build.
   */
  parseBuild = (file: string, text: string): Build => {
    const saved: unknown = JSON.parse(text);
    if (!isBuild(saved)) {
      throw new Error(`${file} isn't a cached build: delete it and build again.`);
    }
    return saved;
  },
  /**
   * Reads one cached build.
   * @param {string} file - The cache file.
   * @returns {Promise<Build | null>} The build, or null when nothing is cached under that key.
   */
  readCached = async (file: string): Promise<Build | null> => {
    const text = await readText(file);
    if (text === null) {
      return null;
    }
    return parseBuild(file, text);
  },
  /**
   * Runs a pass and caches what it made under its key.
   * @param {Step} step - The pass and the build it receives.
   * @param {BuildOptions} options - The cache and context.
   * @param {string} key - The pass's cache key.
   * @returns {Promise<Build>} The pass's output.
   */
  runAndKeep = async (step: Step, options: BuildOptions, key: string): Promise<Build> => {
    const output = await step.pass.run(step.input, options.context);
    await options.cache?.set(key, output);
    return output;
  },
  /**
   * The build the first pass receives: the timeline, and the saved script when there is one.
   * @param {BuildOptions} options - The build's options.
   * @returns {Build} The starting build.
   */
  startOf = (options: BuildOptions): Build => {
    if (options.script) {
      return { script: options.script, timeline: options.timeline };
    }
    return { timeline: options.timeline };
  },
  /**
   * Whether a stored file is still there.
   * @param {PassContext} context - The build's context: its store.
   * @param {AssetRef} asset - The file.
   * @returns {Promise<boolean>} True when it can be read.
   */
  stillThere = async (context: PassContext, asset: AssetRef): Promise<boolean> => {
    try {
      await access(context.store.path(asset));
      return true;
    } catch {
      return false;
    }
  },
  /**
   * The files passes stored that a build points at: the script's recordings and the
   * composition's files. The timeline's footage and screens are the recording's, not a pass's.
   * @param {Build} built - A build.
   * @returns {AssetRef[]} Those files.
   */
  storedAssets = (built: Build): AssetRef[] => [
    ...(built.script?.lines ?? []).flatMap((line) => [line.audio?.asset ?? null].filter((asset) => asset !== null)),
    ...compositionAssets(built.composition),
  ],
  /**
   * The files a cached build points at that are gone from the store (a deleted voice/ folder),
   * so a hit that would hand on missing clips runs the pass again instead.
   * @param {Build} cached - The cached build.
   * @param {PassContext} context - The build's context: its store.
   * @returns {Promise<string[]>} The missing files' paths.
   */
  missingFrom = async (cached: Build, context: PassContext): Promise<string[]> => {
    const assets = storedAssets(cached),
      there = await Promise.all(
        assets.map(async (asset) => {
          const found = await stillThere(context, asset);
          return found;
        }),
      );
    return assets.filter((_asset, index) => there[index] !== true).map((asset) => asset.path);
  },
  /**
   * Runs one pass, or takes its output from the cache when this exact input was built before.
   * @param {Step} step - The pass and the build it receives.
   * @param {BuildOptions} options - The cache and context.
   * @returns {Promise<Build>} The pass's output.
   */
  runPass = async (step: Step, options: BuildOptions): Promise<Build> => {
    const { cache, context } = options,
      key = cacheKey(step, context),
      cached = (await cache?.get(key)) ?? null,
      missing = cached && (await missingFrom(cached, context));
    if (cached && missing?.length === NONE) {
      context.log(`${step.pass.name}: unchanged, skipped`);
      return cached;
    }
    if (missing) {
      context.log(`${step.pass.name}: running again, since files it made are gone: ${missing.join(", ")}`);
    } else {
      context.log(`${step.pass.name}: running`);
    }
    return runAndKeep(step, options, key);
  },
  /**
   * Runs the passes from one index to the end, in order.
   * @param {number} index - The pass to run next.
   * @param {Build} input - What the passes so far made.
   * @param {BuildOptions} options - The passes, cache and context.
   * @returns {Promise<Build>} The finished build.
   */
  runFrom = async (index: number, input: Build, options: BuildOptions): Promise<Build> => {
    const pass = options.passes[index];
    if (!pass) {
      return input;
    }
    return runFrom(index + NEXT, await runPass({ input, pass }, options), options);
  },
  /**
   * Builds a timeline into a film's parts by running the passes in order. A composition that
   * wouldn't render (an overlay no renderer draws, text in a style it never defined) fails the
   * build, naming the problems, rather than failing at render or vanishing from the film.
   * @param {BuildOptions} options - The timeline, saved script, passes, context and cache.
   * @returns {Promise<Build>} What the last pass returned.
   */
  build = async (options: BuildOptions): Promise<Build> => {
    const finished = await runFrom(FIRST, startOf(options), options),
      problems = (finished.composition && checkComposition(finished.composition)) ?? [];
    if (problems.length > NONE) {
      throw new Error(`The passes made a composition that won't render: ${problems.join(" ")}`);
    }
    return finished;
  },
  /**
   * Writes a file aside and renames it into place, so a build stopped mid-write never leaves
   * half a file for the next build to read.
   * @param {string} file - Where it goes.
   * @param {string} text - What it holds.
   * @returns {Promise<void>} Resolves once it is in place.
   */
  writeWhole = async (file: string, text: string): Promise<void> => {
    const partial = `${file}.partial`;
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(partial, text);
    await rename(partial, file);
  },
  /**
   * A cache kept as one JSON file per key in a folder.
   * @param {string} root - The folder. Created on the first write.
   * @returns {Cache} The cache.
   */
  folderCache = (root: string): Cache => {
    const file = (key: string): string => path.join(root, `${key}.json`);
    return {
      get: async (key) => {
        const found = await readCached(file(key));
        return found;
      },
      set: async (key, saved) => {
        await writeWhole(file(key), JSON.stringify(saved));
      },
    };
  };

export { build, folderCache };
export type { BuildOptions, Cache };
