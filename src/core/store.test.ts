import { describe, expect, it } from "vitest";
import { readFile, writeFile } from "node:fs/promises";
import { folderStore } from "#core/store";
import { hashBytes } from "#core/hash";
import { inTempFolder } from "#core/temp.fixture";
import path from "node:path";

/**
 * Writes a file the way a recording tool would, outside the store.
 * @param {string} file - Where.
 * @param {string} text - What it holds.
 * @returns {Promise<string>} The file.
 */
const written = async (file: string, text: string): Promise<string> => {
    await writeFile(file, text);
    return file;
  };

describe(folderStore, () => {
  it("stores bytes under their name and reads them back", async () => {
    expect.assertions(3);
    await inTempFolder(async (root) => {
      const store = folderStore(path.join(root, "project")),
        bytes = new TextEncoder().encode("a screenshot"),
        asset = await store.put("screens/s1.png", bytes);
      expect(asset).toStrictEqual({ path: path.join("screens", "s1.png"), sha256: hashBytes(bytes) });
      await expect(store.get(asset)).resolves.toStrictEqual(bytes);
      expect(store.path(asset)).toBe(path.join(root, "project", "screens", "s1.png"));
    });
  }, 5000);

  it("takes a file a tool wrote, moving it into the store", async () => {
    expect.assertions(3);
    await inTempFolder(async (root) => {
      const store = folderStore(path.join(root, "project")),
        recording = await written(path.join(root, "recording.webm"), "footage"),
        asset = await store.take("footage.webm", recording);
      expect(asset).toStrictEqual({ path: "footage.webm", sha256: hashBytes("footage") });
      await expect(readFile(store.path(asset), "utf8")).resolves.toBe("footage");
      await expect(readFile(recording)).rejects.toThrow("ENOENT");
    });
  }, 5000);

  it("refuses names outside its folder", async () => {
    expect.assertions(3);
    await inTempFolder(async (root) => {
      const store = folderStore(path.join(root, "project")),
        bytes = new Uint8Array(1);
      await expect(store.put("../escape.png", bytes)).rejects.toThrow('"../escape.png" is outside the store');
      await expect(store.put(path.join(root, "absolute.png"), bytes)).rejects.toThrow("is outside the store");
      expect(() => store.path({ path: "../../etc/passwd", sha256: "" })).toThrow("is outside the store");
    });
  }, 5000);

  it("takes a name that only starts with two dots as a name inside it", async () => {
    expect.assertions(1);
    await inTempFolder(async (root) => {
      const store = folderStore(root),
        asset = await store.put("..cache/clip.mp3", new Uint8Array(1));
      expect(store.path(asset)).toBe(path.join(root, "..cache", "clip.mp3"));
    });
  }, 5000);
});
