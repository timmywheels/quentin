/**
 * A project on disk: one folder per scenario holding its timeline, script and composition
 * beside the assets they point at (screens/, footage, voice/, renders/). Asset paths are
 * relative to the folder, so the folder can be committed or moved whole.
 */
import type { AssetRef, Timeline } from "#formats/timeline";
import { COMPOSITION_VERSION } from "#formats/composition";
import type { Composition } from "#formats/composition";
import { SCRIPT_VERSION } from "#formats/script";
import type { Script } from "#formats/script";
import type { Store } from "#contracts/plugins";
import { TIMELINE_VERSION } from "#formats/timeline";
import { folderStore } from "#core/store";
import path from "node:path";
import { readText } from "#core/files";
import { stableJson } from "#core/hash";

interface Project {
  /** The project's folder: `<dir>/<id>`. */
  readonly root: string;
  /** Where its assets live, relative to the root. */
  readonly store: Store;
  readComposition: () => Promise<Composition | null>;
  readScript: () => Promise<Script | null>;
  readTimeline: () => Promise<Timeline | null>;
  writeComposition: (composition: Composition) => Promise<AssetRef>;
  writeScript: (script: Script) => Promise<AssetRef>;
  writeTimeline: (timeline: Timeline) => Promise<AssetRef>;
}

/** One of the three format files: its name, the version this code reads, and how to tell it. */
interface FormatFile<Format> {
  is: (value: unknown) => value is Format;
  name: string;
  version: number;
}

const INDENT = 2,
  /* The folder in a project that holds its renders. publish and every build find renders by
     renderName alone, long after the render returned: one stored anywhere else is never
     published or cleared. */
  RENDERS = "renders",
  /**
   * The name a renderer stores its output under.
   * @param {string} id - The scenario's id, which is its timeline's.
   * @param {string} format - The format rendered: "mp4", "vtt", "md".
   * @returns {string} `renders/<id>.<format>`, relative to the project's store.
   */
  renderName = (id: string, format: string): string => `${RENDERS}/${id}.${format}`,
  /**
   * JSON as people read it in a pull request: keys sorted, two-space indents and a closing
   * newline, so the same value always writes the same bytes and an edit shows as a small diff.
   * @param {unknown} value - The value to write.
   * @returns {string} The text.
   */
  prettyJson = (value: unknown): string => `${JSON.stringify(JSON.parse(stableJson(value)), null, INDENT)}\n`,
  /**
   * The version a parsed format file says it is.
   * @param {unknown} value - Parsed JSON.
   * @returns {unknown} Its `version`, or null when it has none.
   */
  versionOf = (value: unknown): unknown => {
    if (typeof value === "object" && value !== null && "version" in value) {
      return value.version;
    }
    return null;
  },
  COMPOSITION: FormatFile<Composition> = {
    is: (value): value is Composition => versionOf(value) === COMPOSITION_VERSION,
    name: "composition.json",
    version: COMPOSITION_VERSION,
  },
  SCRIPT: FormatFile<Script> = {
    is: (value): value is Script => versionOf(value) === SCRIPT_VERSION,
    name: "script.json",
    version: SCRIPT_VERSION,
  },
  TIMELINE: FormatFile<Timeline> = {
    is: (value): value is Timeline => versionOf(value) === TIMELINE_VERSION,
    name: "timeline.json",
    version: TIMELINE_VERSION,
  },
  /**
   * Parses a format file, refusing one written in a version this code doesn't read: a file
   * from a newer Quentin would otherwise be misread without a word.
   * @param {string} file - Where it was read from, to name in the error.
   * @param {string} text - The file's text.
   * @param {FormatFile<Format>} format - The file and the version expected.
   * @returns {Format} The value.
   */
  parseFormat = <Format>(file: string, text: string, format: FormatFile<Format>): Format => {
    const value: unknown = JSON.parse(text);
    if (!format.is(value)) {
      throw new Error(`${file} is version ${String(versionOf(value))}; this Quentin reads version ${String(format.version)}.`);
    }
    return value;
  },
  /**
   * Reads one of the project's format files.
   * @param {string} root - The project's folder.
   * @param {FormatFile<Format>} format - Which file.
   * @returns {Promise<Format | null>} The value, or null when the file isn't there yet.
   */
  readFormat = async <Format>(root: string, format: FormatFile<Format>): Promise<Format | null> => {
    const file = path.join(root, format.name),
      text = await readText(file);
    if (text === null) {
      return null;
    }
    return parseFormat(file, text, format);
  },
  /**
   * How to read one of the project's format files.
   * @param {string} root - The project's folder.
   * @param {FormatFile<Format>} format - Which file.
   * @returns {() => Promise<Format | null>} Reads the value, or null when the file isn't there yet.
   */
  reader =
    <Format>(root: string, format: FormatFile<Format>): (() => Promise<Format | null>) =>
    async () => {
      const found = await readFormat(root, format);
      return found;
    },
  /**
   * How to write one of the project's format files: through the store, so it gets an asset
   * ref like any other file.
   * @param {Store} store - The project's store.
   * @param {FormatFile<Format>} format - Which file.
   * @returns {(value: Format) => Promise<AssetRef>} Writes the value.
   */
  writer =
    <Format>(store: Store, format: FormatFile<Format>): ((value: Format) => Promise<AssetRef>) =>
    async (value) => {
      const written = await store.put(format.name, new TextEncoder().encode(prettyJson(value)));
      return written;
    },
  /**
   * Opens a scenario's project folder. Nothing is created until something is written.
   * @param {string} dir - Where projects live.
   * @param {string} id - The scenario's id: the folder's name.
   * @returns {Project} The project.
   */
  openProject = (dir: string, id: string): Project => {
    const root = path.join(dir, id),
      store = folderStore(root);
    /* The store keeps assets inside the root, but only this keeps the root inside `dir`. */
    if (path.dirname(path.resolve(dir, id)) !== path.resolve(dir)) {
      throw new Error(`Scenario id "${id}" must be a simple folder name: letters, digits, dots, dashes and underscores.`);
    }
    return {
      readComposition: reader(root, COMPOSITION),
      readScript: reader(root, SCRIPT),
      readTimeline: reader(root, TIMELINE),
      root,
      store,
      writeComposition: writer(store, COMPOSITION),
      writeScript: writer(store, SCRIPT),
      writeTimeline: writer(store, TIMELINE),
    };
  };

export { RENDERS, openProject, renderName };
export type { Project };
