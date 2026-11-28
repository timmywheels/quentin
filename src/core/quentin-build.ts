/**
 * Building for `quentin()`: the preset's passes over the saved timeline and script, with a
 * cache in the project, and the script and composition saved for the next command.
 */
import type { AssetRef, Timeline } from "#formats/timeline";
import type { Brand, Build, PassContext, Store } from "#contracts/plugins";
import { build, folderCache } from "#core/build";
import type { BrandFiles } from "#core/config";
import type { Project } from "#core/project";
import type { Script } from "#formats/script";
import type { Setup } from "#core/quentin-setup";
import { isMissing } from "#core/files";
import path from "node:path";
import { readFile } from "node:fs/promises";

/* The pass cache sits in the project, so deleting the project folder clears it too. */
const CACHE = "cache",
  /**
   * Copies one of the brand's files into the store, where the passes and renderers read it.
   * @param {Store} store - The project's store.
   * @param {string} file - The file, as the config names it.
   * @param {{ field: string; name: string }} to - The config field naming it, and its name in the store.
   * @returns {Promise<AssetRef>} The copy.
   */
  copied = async (store: Store, file: string, to: { field: string; name: string }): Promise<AssetRef> => {
    try {
      return await store.put(to.name, await readFile(file));
    } catch (error) {
      if (isMissing(error)) {
        throw new Error(`There's no file at ${file}, which ${to.field} names: from the CLI, it is relative to the config file.`, { cause: error });
      }
      throw error;
    }
  },
  /**
   * The brand's logo copied into the store, or nothing when it has none.
   * @param {BrandFiles} brand - The config's brand.
   * @param {Store} store - The project's store.
   * @returns {Promise<Pick<Brand, "logo">>} The logo, or nothing.
   */
  logoIn = async (brand: BrandFiles, store: Store): Promise<Pick<Brand, "logo">> => {
    if (typeof brand.logo !== "string") {
      return {};
    }
    return { logo: await copied(store, brand.logo, { field: "brand.logo", name: `brand/${path.basename(brand.logo)}` }) };
  },
  /**
   * The brand's fonts copied into the store, numbered so two families' "Regular.ttf" stay apart.
   * @param {BrandFiles} brand - The config's brand.
   * @param {Store} store - The project's store.
   * @returns {Promise<Pick<Brand, "fonts">>} The fonts, or nothing when it names none.
   */
  fontsIn = async (brand: BrandFiles, store: Store): Promise<Pick<Brand, "fonts">> => {
    if (!brand.fonts) {
      return {};
    }
    const fonts = await Promise.all(
      brand.fonts.map(async (font, index) => {
        const copy = await copied(store, font, { field: "brand.fonts", name: `brand/fonts/${String(index)}-${path.basename(font)}` });
        return copy;
      }),
    );
    return { fonts };
  },
  /**
   * The brand with its logo and fonts copied into the project's store under brand/, where the
   * stage pass and the renderers read them. Copied on every build, so a new logo is used at once.
   * @param {BrandFiles} brand - The config's brand.
   * @param {Store} store - The project's store.
   * @returns {Promise<Brand>} The brand the passes are given.
   */
  brandIn = async (brand: BrandFiles, store: Store): Promise<Brand> => {
    const [logo, fonts] = await Promise.all([logoIn(brand, store), fontsIn(brand, store)]);
    return { name: brand.name, ...logo, ...fonts };
  },
  /**
   * What the passes are given beyond the build: the config's audience, brand and models.
   * @param {Setup} setup - The config and log.
   * @param {Project} project - The scenario's project, whose store the passes write to.
   * @returns {Promise<PassContext>} The context.
   */
  contextFor = async (setup: Setup, project: Project): Promise<PassContext> => {
    const { config, log } = setup,
      brand = await brandIn(config.brand, project.store);
    return {
      audience: config.audience ?? "external",
      brand,
      log,
      store: project.store,
      ...(config.judge && { judge: config.judge }),
      ...(config.voice && { voice: config.voice }),
      ...(config.writer && { writer: config.writer }),
    };
  },
  /**
   * Saves what a build made: the script people edit, and the composition renderers read.
   * @param {Project} project - The scenario's project.
   * @param {Build} built - The finished build.
   * @returns {Promise<Build>} The build, saved.
   */
  saveBuild = async (project: Project, built: Build): Promise<Build> => {
    const { composition, script } = built;
    await Promise.all([script && project.writeScript(script), composition && project.writeComposition(composition)]);
    return built;
  },
  /**
   * Builds a saved timeline with the config's preset and saves the result. The saved script
   * goes in, so lines a person locked in it survive the rebuild.
   * @param {Setup} setup - The config and log.
   * @param {Project} project - The scenario's project.
   * @param {{ script: Script | null; timeline: Timeline }} saved - The saved timeline, and the script when there is one.
   * @returns {Promise<Build>} The finished build, saved.
   */
  buildProject = async (setup: Setup, project: Project, saved: { script: Script | null; timeline: Timeline }): Promise<Build> => {
    const cache = folderCache(path.join(project.root, CACHE));
    setup.log(`Building "${saved.timeline.id}" with the ${setup.config.preset.name} preset`);
    return saveBuild(
      project,
      await build({
        cache,
        context: await contextFor(setup, project),
        passes: setup.config.preset.passes,
        timeline: saved.timeline,
        ...(saved.script && { script: saved.script }),
      }),
    );
  };

export { buildProject };
