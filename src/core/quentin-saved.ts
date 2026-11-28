/**
 * Reading back what earlier commands saved in a scenario's project: the timeline, the build,
 * the renders. A file that isn't there yet is an error naming the command that makes it.
 */
import type { AssetRef, Timeline } from "#formats/timeline";
import type { Build, Output } from "#contracts/plugins";
import { RENDERS, renderName } from "#core/project";
import { checkComposition, checkScript, checkTimeline } from "#formats/validate";
import { hashBytes, hashJson } from "#core/hash";
import { readFile, readdir, rm } from "node:fs/promises";
import type { Composition } from "#formats/composition";
import type { Project } from "#core/project";
import type { Script } from "#formats/script";
import { isMissing } from "#core/files";
import path from "node:path";

/**
 * What changed since the composition was built from them, comparing content hashes the way
 * the cut made them: the timeline's, and the script's when either has one.
 * @param {Composition} composition - The saved composition.
 * @param {{ script: Script | null; timeline: Timeline }} saved - The saved timeline and script.
 * @returns {string | null} "the timeline" or "the script", or null when the composition is current.
 */
const changedSince = (composition: Composition, saved: { script: Script | null; timeline: Timeline }): string | null => {
    const { source } = composition;
    if (source.timeline.sha256 !== hashJson(saved.timeline)) {
      return "the timeline";
    }
    if ((source.script?.sha256 ?? null) !== ((saved.script && hashJson(saved.script)) ?? null)) {
      return "the script";
    }
    return null;
  },
  /**
   * Why a saved composition can't be rendered: it was built from another timeline or script.
   * @param {string} id - The scenario's id.
   * @param {Composition} composition - The saved composition.
   * @param {{ script: Script | null; timeline: Timeline }} saved - The saved timeline and script.
   * @returns {string | null} The problem, or null when the composition is current.
   */
  staleProblem = (id: string, composition: Composition, saved: { script: Script | null; timeline: Timeline }): string | null => {
    const changed = changedSince(composition, saved);
    if (changed === null) {
      return null;
    }
    return `${changed} changed since the last build: run quentin build ${id} first.`;
  },
  /**
   * The saved timeline, which every command after record starts from.
   * @param {Project} project - The scenario's project.
   * @returns {Promise<Timeline>} The timeline.
   */
  savedTimeline = async (project: Project): Promise<Timeline> => {
    const timeline = await project.readTimeline(),
      id = path.basename(project.root);
    if (!timeline) {
      throw new Error(`"${id}" hasn't been recorded yet: run quentin record ${id} first.`);
    }
    return timeline;
  },
  /**
   * Refuses a composition built from another timeline or script: its cuts are timed on footage
   * that has since been recorded over.
   * @param {string} id - The scenario's id.
   * @param {Composition} composition - The saved composition.
   * @param {{ script: Script | null; timeline: Timeline }} saved - The saved timeline and script.
   * @returns {void} Nothing; it throws to refuse.
   */
  refuseStale = (id: string, composition: Composition, saved: { script: Script | null; timeline: Timeline }): void => {
    const stale = staleProblem(id, composition, saved);
    if (stale !== null) {
      throw new Error(`"${id}": ${stale}`);
    }
  },
  /**
   * The saved build a renderer reads: timeline, composition and, when there is one, script.
   * @param {Project} project - The scenario's project.
   * @returns {Promise<Build>} The build.
   */
  savedBuild = async (project: Project): Promise<Build> => {
    const [timeline, script, composition] = await Promise.all([savedTimeline(project), project.readScript(), project.readComposition()]),
      id = path.basename(project.root);
    if (!composition) {
      throw new Error(`"${id}" hasn't been built yet: run quentin build ${id} first.`);
    }
    refuseStale(id, composition, { script, timeline });
    return { composition, timeline, ...(script && { script }) };
  },
  /**
   * The names in a folder.
   * @param {string} folder - The folder.
   * @returns {Promise<string[]>} Its entries' names; none when the folder isn't there yet.
   */
  namesIn = async (folder: string): Promise<string[]> => {
    try {
      return await readdir(folder);
    } catch (error) {
      if (isMissing(error)) {
        return [];
      }
      throw error;
    }
  },
  /**
   * The renders on disk for a scenario: `renders/<id>.<format>`, each with its hash. Whatever
   * the last render of each format wrote is there, so this is the latest of each.
   * @param {Project} project - The scenario's project.
   * @returns {Promise<Output[]>} One output per render file, by name.
   */
  savedRenders = async (project: Project): Promise<Output[]> => {
    const folder = path.join(project.root, RENDERS),
      prefix = `${path.basename(project.root)}.`,
      names = await namesIn(folder);
    return Promise.all(
      names
        .filter((name) => name.startsWith(prefix))
        .toSorted()
        .map(async (name) => ({
          asset: { path: path.join(RENDERS, name), sha256: hashBytes(await readFile(path.join(folder, name))) },
          format: name.slice(prefix.length),
        })),
    );
  },
  /**
   * A render, checked to be where savedRenders will find it: a renderer that stored it under
   * another name would make a film nobody can publish, and a build would never clear it.
   * @param {AssetRef} asset - What the renderer returned.
   * @param {string} id - The scenario's id.
   * @param {string} format - The format rendered.
   * @returns {AssetRef} The same render.
   */
  findable = (asset: AssetRef, id: string, format: string): AssetRef => {
    const expected = renderName(id, format);
    if (asset.path !== expected) {
      throw new Error(`The ${format} renderer stored ${asset.path}, but publish only finds ${expected}: store the render under renderName(id, format) from quentin/plugin.`);
    }
    return asset;
  },
  /**
   * Removes a scenario's renders: a build makes every earlier render stale, and publishing
   * one would send a film made before the latest script, look or redaction.
   * @param {Project} project - The scenario's project.
   * @returns {Promise<void>} Resolves once they are gone.
   */
  clearRenders = async (project: Project): Promise<void> => {
    const renders = await savedRenders(project);
    await Promise.all(
      renders.map(async ({ asset }) => {
        await rm(path.join(project.root, asset.path), { force: true });
      }),
    );
  },
  /**
   * Prefixes each problem with the file it is in.
   * @param {string} file - The file's name.
   * @param {string[]} problems - What a check found.
   * @returns {string[]} The problems, each naming the file.
   */
  inFile = (file: string, problems: string[]): string[] => problems.map((problem) => `${file}: ${problem}`),
  /**
   * The script's problems, when there is a script.
   * @param {Script | null} script - The saved script.
   * @param {Timeline} timeline - The saved timeline.
   * @returns {string[]} Its problems; none without a script.
   */
  scriptProblems = (script: Script | null, timeline: Timeline): string[] => {
    if (!script) {
      return [];
    }
    return inFile("script.json", checkScript(script, timeline));
  },
  /**
   * The composition's problems, when there is a composition: its own, and being built from
   * another timeline or script than the saved ones.
   * @param {string} id - The scenario's id.
   * @param {Composition | null} composition - The saved composition.
   * @param {{ script: Script | null; timeline: Timeline }} saved - The saved timeline and script.
   * @returns {string[]} Its problems; none without a composition.
   */
  compositionProblems = (id: string, composition: Composition | null, saved: { script: Script | null; timeline: Timeline }): string[] => {
    if (!composition) {
      return [];
    }
    const stale = staleProblem(id, composition, saved);
    return inFile("composition.json", [...checkComposition(composition), ...[stale].filter((problem) => problem !== null)]);
  },
  /**
   * Checks the saved files with the formats' own checks. A script or composition not built
   * yet isn't a problem; a missing timeline is, since then there is nothing to check.
   * @param {Project} project - The scenario's project.
   * @returns {Promise<string[]>} The problems, each naming its file; empty when all are sound.
   */
  checkSaved = async (project: Project): Promise<string[]> => {
    const [timeline, script, composition] = await Promise.all([savedTimeline(project), project.readScript(), project.readComposition()]),
      id = path.basename(project.root);
    return [...inFile("timeline.json", checkTimeline(timeline)), ...scriptProblems(script, timeline), ...compositionProblems(id, composition, { script, timeline })];
  };

export { checkSaved, clearRenders, findable, savedBuild, savedRenders, savedTimeline };
