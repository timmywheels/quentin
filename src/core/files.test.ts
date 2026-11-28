import { describe, expect, it } from "vitest";
import { isMissing, readText } from "#core/files";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

describe(readText, () => {
  it("reads a file, gives null for one that isn't there, and throws on anything else", async () => {
    expect.assertions(3);
    const root = await mkdtemp(path.join(os.tmpdir(), "quentin-files-"));
    try {
      await writeFile(path.join(root, "here.txt"), "Omar");
      await expect(readText(path.join(root, "here.txt"))).resolves.toBe("Omar");
      await expect(readText(path.join(root, "gone.txt"))).resolves.toBeNull();
      await expect(readText(root)).rejects.toThrow("EISDIR");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  }, 5000);
});

describe(isMissing, () => {
  it("is true only for a missing file", () => {
    expect.assertions(1);
    const missing = Object.assign(new Error("gone"), { code: "ENOENT" });
    expect([isMissing(missing), isMissing(new Error("other")), isMissing("ENOENT")]).toStrictEqual([true, false, false]);
  }, 1000);
});
