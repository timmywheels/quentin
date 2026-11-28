import { WORK, chapterFile, cjkFor, highlightFile, prepareWork, workFiles } from "#renderers/work";
import { describe, expect, it } from "vitest";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import type { AssetRef } from "#formats/timeline";
import type { Composition } from "#formats/composition";
import { composition as example } from "#formats/examples/add-customer";
import path from "node:path";
import { tmpdir } from "node:os";

const silent: Composition = { ...example, captions: [], chapters: [], cursor: [], overlays: [] },
  /**
   * A fresh folder holding a file at each font's path, its path as its contents.
   * @param {AssetRef[]} fonts - The fonts.
   * @returns {Promise<string>} The folder.
   */
  storeFonts = async (fonts: readonly AssetRef[]): Promise<string> => {
    const root = await mkdtemp(path.join(tmpdir(), "quentin-work-fonts-"));
    await Promise.all(
      fonts.map(async (font) => {
        await mkdir(path.dirname(path.join(root, font.path)), { recursive: true });
        await writeFile(path.join(root, font.path), font.path);
      }),
    );
    return root;
  };

describe(chapterFile, () => {
  it("runs each chapter to the next and the last to the end, with titles kept literal", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(chapterFile({ ...example, chapters: [{ at: 4975, title: "Save; done = #1" }, { at: 0, title: "Open the form" }] })).toBe(
      [
        ";FFMETADATA1\n",
        "[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=4975\ntitle=Open the form\n",
        String.raw`[CHAPTER]
TIMEBASE=1/1000
START=4975
END=7525
title=Save\; done \= \#1
`,
      ].join("\n"),
    );
  });
});

describe(workFiles, () => {
  it("makes the cursor sprites, highlight outlines, subtitles and chapters a composition uses", { timeout: 5000 }, async () => {
    expect.assertions(1);
    const files = await workFiles({ ...example, overlays: [...example.overlays, { at: 0, duration: 100, kind: "text", rect: example.footage.rect, style: "caption", text: "Hi" }] });
    expect(Object.keys(files).toSorted()).toStrictEqual([WORK.captions, WORK.chapters, WORK.cursor, WORK.pressed, WORK.texts, highlightFile(0)].toSorted());
  });

  it("makes none of them for a film with no cursor, text or chapters, and only the resting cursor when it is never pressed", { timeout: 5000 }, async () => {
    expect.assertions(2);
    await expect(workFiles(silent)).resolves.toStrictEqual({});
    await expect(workFiles({ ...silent, cursor: [{ at: 0, left: 10, top: 10 }] }).then((files) => Object.keys(files))).resolves.toStrictEqual([WORK.cursor]);
  });
});

describe("workFiles with a damaged font", () => {
  it("still sets the captions when a brand font is cut short, sizing them as a typical font", { timeout: 5000 }, async () => {
    expect.assertions(1);
    // A TrueType tag and three tables, cut off inside the table directory.
    const cut = Uint8Array.of(0, 1, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0x4F, 0x53, 0x2F, 0x32),
      files = await workFiles(example, [{ bytes: cut, name: `${WORK.fonts}/0-Brand.ttf` }]);
    expect(String(files[WORK.captions]).split("\n").find((line) => line.startsWith("Style:"))?.split(",").slice(0, 3)).toStrictEqual(["Style: caption", "Inter", "52.8"]);
  });
});

describe(cjkFor, () => {
  it("names CJK families libass can open on macOS, and none where fontconfig's fallback finds one", { timeout: 1000 }, () => {
    expect.assertions(2);
    expect(cjkFor("darwin")).toStrictEqual({ chinese: "Hiragino Sans GB", japanese: "Hiragino Sans" });
    expect(cjkFor("linux")).toBeNull();
  });
});

describe(prepareWork, () => {
  it("writes the work files into a fresh scratch folder", { timeout: 5000 }, async () => {
    expect.assertions(1);
    const work = await prepareWork({ ...silent, chapters: example.chapters }, (asset) => asset.path);
    try {
      await expect(readdir(work)).resolves.toStrictEqual([WORK.chapters]);
    } finally {
      await rm(work, { force: true, recursive: true });
    }
  });

  it("gathers the composition's fonts into one numbered fonts folder, so two files with one name both arrive", { timeout: 5000 }, async () => {
    expect.assertions(2);
    const fonts: AssetRef[] = [
        { path: "brand/Brand.ttf", sha256: "0".repeat(64) },
        { path: "other/Brand.ttf", sha256: "1".repeat(64) },
      ],
      store = await storeFonts(fonts),
      work = await prepareWork({ ...silent, fonts }, (asset) => path.join(store, asset.path));
    try {
      await expect(readdir(path.join(work, WORK.fonts))).resolves.toStrictEqual(["0-Brand.ttf", "1-Brand.ttf"]);
      await expect(readFile(path.join(work, WORK.fonts, "1-Brand.ttf"), "utf8")).resolves.toBe("other/Brand.ttf");
    } finally {
      await Promise.all([rm(work, { force: true, recursive: true }), rm(store, { force: true, recursive: true })]);
    }
  });
});
