/**
 * Reading files that may not be there yet: a project before its first build, a cache before
 * its first entry. Missing is an answer; any other failure is thrown.
 */
import { readFile } from "node:fs/promises";

/**
 * Whether an error is a missing file or folder.
 * @param {unknown} error - What a file read threw.
 * @returns {boolean} True when it isn't there.
 */
const isMissing = (error: unknown): boolean => error instanceof Error && "code" in error && error.code === "ENOENT",
  /**
   * Reads a file's text.
   * @param {string} file - The file.
   * @returns {Promise<string | null>} Its text, or null when it isn't there.
   */
  readText = async (file: string): Promise<string | null> => {
    try {
      return await readFile(file, "utf8");
    } catch (error) {
      if (isMissing(error)) {
        return null;
      }
      throw error;
    }
  };

export { isMissing, readText };
