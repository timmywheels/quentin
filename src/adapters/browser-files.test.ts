import { describe, expect, it } from "vitest";
import { mkdir, realpath, symlink, writeFile } from "node:fs/promises";
import { uploadFiles, uploadable, withUploads } from "#adapters/browser-files";
import path from "node:path";
import { tempDir } from "#core/temp.fixture";

/* An uploads folder holding one photo, beside a secret the film must never send. */
const folders = async (): Promise<{ secret: string; uploads: string }> => {
  const dir = await realpath(await tempDir()),
    uploads = path.join(dir, "uploads"),
    secret = path.join(dir, "id_rsa");
  await mkdir(path.join(uploads, "photos"), { recursive: true });
  await writeFile(path.join(uploads, "photos", "van.png"), "png");
  await writeFile(secret, "key");
  return { secret, uploads };
};

describe(uploadFiles, () => {
  it("lists the uploads folder's files by their names there, leaving out links, and none without a folder", async () => {
    expect.assertions(2);
    const { secret, uploads } = await folders();
    await writeFile(path.join(uploads, "menu.pdf"), "pdf");
    await symlink(secret, path.join(uploads, "key.png"));
    await expect(uploadFiles(uploads)).resolves.toStrictEqual(["menu.pdf", path.join("photos", "van.png")]);
    await expect(uploadFiles("")).resolves.toStrictEqual([]);
  }, 5000);
});

describe(uploadable, () => {
  it("finds a file by its name in the uploads folder, or by its full path there", async () => {
    expect.assertions(2);
    const { uploads } = await folders(),
      van = path.join(uploads, "photos", "van.png");
    await expect(uploadable(uploads, "photos/van.png")).resolves.toBe(van);
    await expect(uploadable(uploads, van)).resolves.toBe(van);
  }, 5000);

  it("refuses any file outside the uploads folder, however it is named", async () => {
    expect.assertions(4);
    const { secret, uploads } = await folders(),
      refused = `isn't a file in the uploads folder (${uploads}): the browser only uploads files from there.`;
    await symlink(secret, path.join(uploads, "key.png"));
    await expect(uploadable(uploads, secret)).rejects.toThrow(`"${secret}" ${refused}`);
    await expect(uploadable(uploads, "../id_rsa")).rejects.toThrow(`"../id_rsa" ${refused}`);
    await expect(uploadable(uploads, "key.png")).rejects.toThrow(`"key.png" ${refused}`);
    await expect(uploadable(uploads, "photos/missing.png")).rejects.toThrow(`"photos/missing.png" ${refused}`);
  }, 5000);

  it("uploads nothing, and offers no upload, when the film was given no uploads folder", async () => {
    expect.assertions(3);
    const { secret, uploads } = await folders();
    await expect(uploadable("", secret)).rejects.toThrow("The browser has no uploads folder, so it uploads nothing");
    expect(withUploads(["click", "upload", "wait"], "")).toStrictEqual(["click", "wait"]);
    expect(withUploads(["click", "upload", "wait"], uploads)).toStrictEqual(["click", "upload", "wait"]);
  }, 5000);
});
