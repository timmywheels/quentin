/**
 * The Store on disk: a folder of files, each named by the caller and identified by its hash.
 * Asset paths are relative to the folder, so a timeline and its assets move together.
 */
import { copyFile, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import type { AssetRef } from "#formats/timeline";
import type { Store } from "#contracts/plugins";
import { hashBytes } from "#core/hash";
import path from "node:path";

const FIRST = 0,
  /**
   * Rejects a name that would land outside the store's folder.
   * @param {string} name - A relative path inside the store.
   * @returns {string} The name, normalised.
   */
  inside = (name: string): string => {
    const clean = path.normalize(name);
    /* Compared by segment: "..cache/clip.mp3" is a folder inside, "../clip.mp3" is not. */
    if (path.isAbsolute(clean) || clean.split(path.sep).at(FIRST) === "..") {
      throw new Error(`"${name}" is outside the store: asset names are relative paths inside it.`);
    }
    return clean;
  },
  /**
   * Moves a file, copying when the move crosses disks.
   * @param {string} from - The file to move.
   * @param {string} to - Where it goes.
   * @returns {Promise<void>} Resolves once moved.
   */
  move = async (from: string, to: string): Promise<void> => {
    try {
      await rename(from, to);
    } catch {
      await copyFile(from, to);
      await rm(from, { force: true });
    }
  },
  /**
   * A store kept in a folder on disk.
   * @param {string} root - The folder. Created on the first write.
   * @returns {Store} The store.
   */
  folderStore = (root: string): Store => {
    const locate = (asset: AssetRef): string => path.join(root, inside(asset.path)),
      write = async (name: string, bytes: Uint8Array): Promise<AssetRef> => {
        const file = path.join(root, inside(name));
        await mkdir(path.dirname(file), { recursive: true });
        await writeFile(file, bytes);
        return { path: inside(name), sha256: hashBytes(bytes) };
      };
    return {
      get: async (asset) => new Uint8Array(await readFile(locate(asset))),
      path: locate,
      put: write,
      take: async (name, file) => {
        const target = path.join(root, inside(name));
        await mkdir(path.dirname(target), { recursive: true });
        await move(file, target);
        return { path: inside(name), sha256: hashBytes(await readFile(target)) };
      },
    };
  };

export { folderStore };
