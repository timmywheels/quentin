/**
 * A folder as a Sink: copies the films into it, for a shared drive, a static site or CI
 * artifacts, each with the files it links to (a guide's screenshots) at the same relative
 * paths, so its links work there. The url it returns is the folder's file:// url.
 */
import type { Output, Sink, Store } from "#contracts/plugins";
import { mkdir, writeFile } from "node:fs/promises";
import { companionsOf } from "#core/companions";
import path from "node:path";
import { pathToFileURL } from "node:url";

const NOTHING = 0,
  /**
   * Writes a file into the folder, making the folders it sits in.
   * @param {string} file - Where it goes.
   * @param {Uint8Array} bytes - What it holds.
   * @returns {Promise<void>} Resolves once written.
   */
  place = async (file: string, bytes: Uint8Array): Promise<void> => {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, bytes);
  },
  /**
   * Copies one output into the folder under its own file name, and the files it links to at
   * their paths relative to it. Bytes are read from the store, so any store works, not only
   * one kept in files.
   * @param {Store} store - Where the output is stored.
   * @param {Output} output - The output.
   * @param {string} dir - The folder.
   * @returns {Promise<void>} Resolves once copied.
   */
  copyOut = async (store: Store, output: Output, dir: string): Promise<void> => {
    const [bytes, companions] = await Promise.all([store.get(output.asset), companionsOf(store, output)]),
      name = path.basename(output.asset.path);
    await Promise.all([
      place(path.join(dir, name), bytes),
      ...companions.map(async (companion) => {
        await place(path.join(dir, companion.relative), companion.bytes);
      }),
    ]);
  },
  /**
   * A sink that copies outputs into a folder, creating it when missing.
   * @param {string} dir - The folder, absolute or relative to where Quentin runs.
   * @returns {Sink} The sink.
   */
  folder = (dir: string): Sink => ({
    publish: async (outputs, _about, store) => {
      const target = path.resolve(dir);
      if (outputs.length === NOTHING) {
        throw new Error("There is nothing to publish: no outputs were given.");
      }
      await mkdir(target, { recursive: true });
      await Promise.all(
        outputs.map(async (output) => {
          await copyOut(store, output, target);
        }),
      );
      return { url: pathToFileURL(target).href };
    },
  });

export { folder };
