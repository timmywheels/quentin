import { composition, timeline } from "#formats/examples/add-customer";
import { describe, expect, it, vi } from "vitest";
import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { ffmpeg } from "#renderers/ffmpeg";
import { folderStore } from "#core/store";
import path from "node:path";
import { tmpdir } from "node:os";

describe(ffmpeg, () => {
  it("makes MP4, WebM and GIF films", () => {
    expect.assertions(1);
    expect(ffmpeg().formats).toStrictEqual(["mp4", "webm", "gif"]);
  }, 1000);

  it("refuses a format it doesn't make, and a build with no composition yet", async () => {
    expect.assertions(2);
    const root = await mkdtemp(path.join(tmpdir(), "quentin-ffmpeg-test-")),
      store = folderStore(root);
    try {
      await expect(ffmpeg().render({ composition, timeline }, "mov", store)).rejects.toThrow('The ffmpeg renderer makes mp4, webm, gif; it can\'t make "mov".');
      await expect(ffmpeg().render({ timeline }, "mp4", store)).rejects.toThrow('"add-customer" has no composition yet: build it (the cut pass makes one) before rendering a film.');
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  }, 5000);

  it("names the film and quotes ffmpeg when ffmpeg can't run, and leaves no scratch folder behind", async () => {
    expect.assertions(2);
    // The scratch folder goes in the system's temp folder; point that at one this test owns.
    const root = await mkdtemp(path.join(tmpdir(), "quentin-ffmpeg-test-")),
      temp = path.join(root, "temp");
    await mkdir(temp);
    vi.stubEnv("TMPDIR", temp);
    try {
      await expect(ffmpeg({ binary: path.join(root, "no-ffmpeg-here") }).render({ composition, timeline }, "mp4", folderStore(root))).rejects.toThrow(
        /^ffmpeg couldn't render renders\/add-customer\.mp4: .*ENOENT/u,
      );
      await expect(readdir(temp)).resolves.toStrictEqual([]);
    } finally {
      vi.unstubAllEnvs();
      await rm(root, { force: true, recursive: true });
    }
  }, 5000);
});
