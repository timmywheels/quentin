/**
 * The files a published output needs beside it. A Markdown guide links to its screenshots by
 * paths relative to itself (renders/add-customer.md links to add-customer/s1.png), so a sink
 * that copied the .md alone would publish broken images. The links in the Markdown are the
 * list of what it needs: whatever renders it and however the outputs were found.
 */
import type { Output, Store } from "#contracts/plugins";
import path from "node:path";

/** A file an output links to, by its path relative to the output's own folder. */
interface Companion {
  bytes: Uint8Array;
  relative: string;
}

const NONE = "",
  /** Link targets in Markdown: `[text](target)` and `![alt](target)`, the text with escapes. */
  LINK = /\[(?:\\.|[^\]\\])*\]\((?<target>[^)\s]+)\)/gu,
  /** A url with a scheme ("https:", "data:", "mailto:"): nothing to copy. */
  SCHEME = /^[a-z][\d+.a-z-]*:/iu,
  /**
   * Whether a link target is a file beside the output, rather than a url, an anchor or a
   * path from the root.
   * @param {string} target - The link's target.
   * @returns {boolean} True for a relative file path.
   */
  isRelative = (target: string): boolean => !SCHEME.test(target) && !target.startsWith("/") && !target.startsWith("#"),
  /**
   * A link target as a path: its percent-encoding undone, its query and anchor dropped, and
   * checked to stay inside the output's folder, so no sink writes outside its own.
   * @param {string} target - The link's target.
   * @param {string} file - The output's name, for the error.
   * @returns {string} The path, relative to the output's folder.
   */
  pathOf = (target: string, file: string): string => {
    const [bare = NONE] = target.split(/[?#]/u),
      relative = path.posix.normalize(decodeURIComponent(bare));
    if (relative === ".." || relative.startsWith("../")) {
      throw new Error(`${file} links to ${target}, outside its own folder, so it can't be published with it.`);
    }
    return relative;
  },
  /**
   * The relative files a Markdown text links to, each once, in order.
   * @param {string} markdown - The text.
   * @param {string} file - Its name, for errors.
   * @returns {string[]} Their paths, relative to the text's folder.
   */
  linkedPaths = (markdown: string, file: string): string[] => {
    const targets = [...markdown.matchAll(LINK)].map((match) => match.groups?.target ?? NONE).filter((target) => target !== NONE && isRelative(target));
    return [...new Set(targets.map((target) => pathOf(target, file)))];
  },
  /**
   * Reads one linked file from the store.
   * @param {Store} store - Where the output is stored.
   * @param {string} file - The output's name in the store.
   * @param {string} relative - The linked file, relative to the output's folder.
   * @returns {Promise<Companion>} The file.
   */
  readCompanion = async (store: Store, file: string, relative: string): Promise<Companion> => {
    try {
      /* A store reads by name; the hash isn't known until the bytes are, and isn't needed. */
      return { bytes: await store.get({ path: path.posix.join(path.posix.dirname(file), relative), sha256: NONE }), relative };
    } catch (error) {
      throw new Error(`${file} links to ${relative}, which isn't beside it: render it again.`, { cause: error });
    }
  },
  /**
   * The files an output links to and needs beside it: a Markdown guide's screenshots. Other
   * formats need none.
   * @param {Store} store - Where the output is stored.
   * @param {Output} output - The output.
   * @returns {Promise<Companion[]>} Each linked file, with its path relative to the output's folder.
   */
  companionsOf = async (store: Store, output: Output): Promise<Companion[]> => {
    if (output.format !== "md") {
      return [];
    }
    const file = output.asset.path,
      markdown = new TextDecoder().decode(await store.get(output.asset));
    return Promise.all(
      linkedPaths(markdown, file).map(async (relative) => {
        const companion = await readCompanion(store, file, relative);
        return companion;
      }),
    );
  };

export { companionsOf };
export type { Companion };
