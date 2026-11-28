/**
 * Which files the browser may upload: only those in the uploads folder the film was given.
 * The file comes from a director, which reads the screen, so a page could talk it into
 * naming ~/.ssh/id_rsa; and a saved timeline replays whatever path it holds. Neither may
 * send a file from anywhere else to the app. A director is offered the folder's files by
 * name, so it never has to name a path.
 */
import { readdir, realpath } from "node:fs/promises";
import type { Action } from "#formats/timeline";
import path from "node:path";

const NONE = "",
  /**
   * Whether a path lies inside a folder, both already resolved.
   * @param {string} folder - The folder, real.
   * @param {string} file - The file, real.
   * @returns {boolean} True when the file is in the folder or below it.
   */
  isInside = (folder: string, file: string): boolean => {
    const relative = path.relative(folder, file),
      [top] = relative.split(path.sep);
    return relative !== NONE && !path.isAbsolute(relative) && top !== "..";
  },
  /**
   * The real path of a file, or null when there is none.
   * @param {string} file - The file.
   * @returns {Promise<string | null>} Its real path, links followed.
   */
  realOrNull = async (file: string): Promise<string | null> => {
    try {
      return await realpath(file);
    } catch {
      return null;
    }
  },
  /**
   * The files in the uploads folder and below it, by their names there: what a director may
   * choose. Links are left out: one could point out of the folder.
   * @param {string} folder - The uploads folder, or "" for none.
   * @returns {Promise<string[]>} The names, sorted; none without a folder.
   */
  uploadFiles = async (folder: string): Promise<string[]> => {
    if (folder === NONE) {
      return [];
    }
    const root = path.resolve(folder),
      entries = await readdir(root, { recursive: true, withFileTypes: true });
    return entries
      .filter((entry) => entry.isFile())
      .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)))
      .toSorted();
  },
  /**
   * The file to upload, checked to be in the uploads folder. A relative name is read from
   * the folder; links are followed first, so one pointing out of the folder is refused too.
   * @param {string} folder - The uploads folder, or "" when the film was given none.
   * @param {string} file - The file the action names.
   * @returns {Promise<string>} Its real path.
   */
  uploadable = async (folder: string, file: string): Promise<string> => {
    if (folder === NONE) {
      throw new Error("The browser has no uploads folder, so it uploads nothing: pass browser({ uploads }) a folder of files the film may pick.");
    }
    const root = await realpath(path.resolve(folder)),
      real = await realOrNull(path.resolve(root, file));
    if (real === null || !isInside(root, real)) {
      throw new Error(`"${file}" isn't a file in the uploads folder (${root}): the browser only uploads files from there.`);
    }
    return real;
  },
  /**
   * What a surface can do: uploading only when it has an uploads folder to pick from, so a
   * director is never offered an upload that would be refused.
   * @param {readonly Action["kind"][]} actions - Everything the surface can do.
   * @param {string} folder - The uploads folder, or "" for none.
   * @returns {readonly Action["kind"][]} The actions to offer.
   */
  withUploads = (actions: readonly Action["kind"][], folder: string): readonly Action["kind"][] => {
    if (folder === NONE) {
      return actions.filter((kind) => kind !== "upload");
    }
    return actions;
  };

export { uploadFiles, uploadable, withUploads };
