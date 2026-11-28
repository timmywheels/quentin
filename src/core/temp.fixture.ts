/**
 * Folders a test owns: each is new (mkdtemp), so no other test or run can share it, and each
 * is removed when its test finishes, whether it passed or not.
 */
import { mkdtemp, rm } from "node:fs/promises";
import type { Store } from "#contracts/plugins";
import { folderStore } from "#core/store";
import { onTestFinished } from "vitest";
import os from "node:os";
import path from "node:path";

/**
 * A new folder, removed when the test finishes.
 * @returns {Promise<string>} The folder.
 */
const tempDir = async (): Promise<string> => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "quentin-test-"));
    onTestFinished(async () => {
      await rm(dir, { force: true, recursive: true });
    });
    return dir;
  },
  /**
   * A store in a new folder, removed when the test finishes.
   * @returns {Promise<Store>} The store.
   */
  tempStore = async (): Promise<Store> => folderStore(await tempDir()),
  /**
   * Runs some work in a new folder and removes the folder after, for code outside a test's
   * own body (a `describe`'s helper) as much as inside it.
   * @param {(root: string) => Promise<void>} run - The work, given the folder.
   * @returns {Promise<void>} Resolves once the work is done and the folder is gone.
   */
  inTempFolder = async (run: (root: string) => Promise<void>): Promise<void> => {
    const root = await mkdtemp(path.join(os.tmpdir(), "quentin-test-"));
    try {
      await run(root);
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  };

export { inTempFolder, tempDir, tempStore };
