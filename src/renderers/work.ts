/**
 * The files ffmpeg reads besides the composition's own assets: the cursor drawn at the
 * canvas's size, each highlight's outline, the text as ASS subtitles, the chapters as ffmpeg metadata, and the
 * composition's fonts gathered in one folder (libass takes a folder of fonts, and the store
 * may keep them anywhere). They are made fresh for each render in a scratch folder, so the
 * store only ever holds finished films.
 */
import type { Canvas, Composition } from "#formats/composition";
import { captionsFile, isText, textsFile } from "#renderers/ass";
import { cursorScale, drawCursor } from "#renderers/sprite";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import type { AssetRef } from "#formats/timeline";
import type { CjkFamilies } from "#renderers/ass";
import { drawHighlight } from "#renderers/highlights";
import { drawRipple } from "#renderers/ripples";
import { fontFacts } from "#renderers/fonts";
import path from "node:path";
import { tmpdir } from "node:os";

/** One of the composition's font files, read, with the name it gets in the fonts folder. */
interface FontFile {
  bytes: Uint8Array;
  name: string;
}

/** What each work file is called inside the scratch folder. */
const WORK = {
    captions: "captions.ass",
    chapters: "chapters.txt",
    cursor: "cursor.png",
    fonts: "fonts",
    pressed: "cursor-pressed.png",
    texts: "texts.ass",
  },
  NONE = 0,
  NEXT = 1,
  /** Families macOS ships and libass can open; elsewhere fontconfig's fallback finds a CJK font. */
  MAC_CJK: CjkFamilies = { chinese: "Hiragino Sans GB", japanese: "Hiragino Sans" },
  /**
   * The CJK families to name on a platform.
   * @param {string} platform - Like `process.platform`.
   * @returns {CjkFamilies | null} The families on macOS; null elsewhere.
   */
  cjkFor = (platform: string): CjkFamilies | null => {
    if (platform === "darwin") {
      return MAC_CJK;
    }
    return null;
  },
  /**
   * The work file a highlight's outline is drawn in.
   * @param {number} index - Its place among the highlight overlays.
   * @returns {string} The file's name.
   */
  highlightFile = (index: number): string => `highlight-${String(index)}.png`,
  /**
   * Each highlight's outline, drawn at its size.
   * @param {Composition} composition - The composition.
   * @returns {Promise<Record<string, Uint8Array>>} The PNGs by work file name.
   */
  highlightFiles = async (composition: Composition): Promise<Record<string, Uint8Array>> => {
    const highlights = composition.overlays.filter((overlay) => overlay.kind === "highlight"),
      drawn = await Promise.all(
        highlights.map(async (overlay) => {
          const png = await drawHighlight(overlay, composition);
          return png;
        }),
      );
    return Object.fromEntries(drawn.map((png, index) => [highlightFile(index), png]));
  },
  /**
   * Whether the cursor is ever pressed, so the smaller pressed cursor is needed.
   * @param {Composition} composition - The composition.
   * @returns {boolean} True when a key is down.
   */
  presses = (composition: Composition): boolean => composition.cursor.some((key) => key.down === true),
  /**
   * A chapter title as ffmpeg metadata reads it literally.
   * @param {string} text - The title.
   * @returns {string} The title with metadata's special characters escaped.
   */
  metadataText = (text: string): string => text.replaceAll(/[\\=;#\n]/gu, String.raw`\$&`),
  /**
   * The chapters as an ffmetadata file: each runs until the next starts, the last to the end.
   * @param {Composition} composition - The composition.
   * @returns {string} The file's contents.
   */
  chapterFile = (composition: Composition): string => {
    const chapters = composition.chapters.toSorted((left, right) => left.at - right.at),
      blocks = chapters.map((chapter, index) => {
        const end = chapters[index + NEXT]?.at ?? composition.duration;
        return `[CHAPTER]\nTIMEBASE=1/1000\nSTART=${String(Math.round(chapter.at))}\nEND=${String(Math.round(end))}\ntitle=${metadataText(chapter.title)}\n`;
      });
    return [";FFMETADATA1\n", ...blocks].join("\n");
  },
  /**
   * The cursor images: the resting cursor, and the pressed one when the cursor is ever down.
   * @param {Canvas} canvas - The canvas, which sets the cursor's size.
   * @param {boolean} pressed - Whether the pressed cursor is needed.
   * @returns {Promise<Record<string, Uint8Array>>} The PNGs by work file name.
   */
  cursorFiles = async (canvas: Canvas, pressed: boolean): Promise<Record<string, Uint8Array>> => {
    const [up, down] = await Promise.all([drawCursor(cursorScale(canvas, false)), drawCursor(cursorScale(canvas, true))]);
    if (pressed) {
      return { [WORK.cursor]: up, [WORK.pressed]: down };
    }
    return { [WORK.cursor]: up };
  },
  /**
   * The composition's font files, read from the store. Each is numbered in the fonts folder,
   * so two brands' "Regular.ttf" never overwrite each other.
   * @param {Composition} composition - The composition.
   * @param {(asset: AssetRef) => string} where - Where the store keeps an asset on disk.
   * @returns {Promise<FontFile[]>} The fonts, with their work file names.
   */
  readFonts = async (composition: Composition, where: (asset: AssetRef) => string): Promise<FontFile[]> => {
    const fonts = await Promise.all(
      (composition.fonts ?? []).map(async (asset, index) => ({ bytes: await readFile(where(asset)), name: `${WORK.fonts}/${String(index)}-${path.basename(asset.path)}` })),
    );
    return fonts;
  },
  /**
   * The subtitle files a composition's text needs, sized by its font files.
   * @param {Composition} composition - The composition.
   * @param {FontFile[]} fonts - Its font files.
   * @returns {Record<string, string>} The ASS files by work file name.
   */
  textFiles = (composition: Composition, fonts: readonly FontFile[]): Record<string, string> => {
    const facts = fonts.flatMap((font) => fontFacts(font.bytes) ?? []),
      cjk = cjkFor(process.platform),
      files: Record<string, string> = {};
    if (composition.captions.length > NONE) {
      files[WORK.captions] = captionsFile(composition, facts, cjk);
    }
    if (composition.overlays.some((overlay) => isText(overlay))) {
      files[WORK.texts] = textsFile(composition, facts, cjk);
    }
    return files;
  },
  /**
   * The work file a ripple's ring is drawn in.
   * @param {number} index - Its place among the ripple overlays.
   * @returns {string} The file's name.
   */
  rippleFile = (index: number): string => `ripple-${String(index)}.png`,
  /**
   * Each ripple's ring, drawn at its full size.
   * @param {Composition} composition - The composition.
   * @returns {Promise<Record<string, Uint8Array>>} The PNGs by work file name.
   */
  rippleFiles = async (composition: Composition): Promise<Record<string, Uint8Array>> => {
    const ripples = composition.overlays.filter((overlay) => overlay.kind === "ripple"),
      drawn = await Promise.all(ripples.map(async (overlay) => {
        const png = await drawRipple(overlay, composition);
        return png;
      }));
    return Object.fromEntries(drawn.map((png, index) => [rippleFile(index), png]));
  },
  /**
   * Every work file a composition needs, by name: only those it uses.
   * @param {Composition} composition - The composition.
   * @param {FontFile[]} [fonts] - Its font files, read; none by default.
   * @returns {Promise<Record<string, Uint8Array | string>>} The files' contents by work file name.
   */
  workFiles = async (composition: Composition, fonts: readonly FontFile[] = []): Promise<Record<string, Uint8Array | string>> => {
    const files: Record<string, Uint8Array | string> = {
      ...textFiles(composition, fonts),
      ...Object.fromEntries(fonts.map((font) => [font.name, font.bytes])),
      ...(await highlightFiles(composition)),
      ...(await rippleFiles(composition)),
    };
    if (composition.cursor.length > NONE) {
      Object.assign(files, await cursorFiles(composition.canvas, presses(composition)));
    }
    if (composition.chapters.length > NONE) {
      files[WORK.chapters] = chapterFile(composition);
    }
    return files;
  },
  /**
   * A fresh scratch folder holding the work files a composition needs. The caller removes it.
   * @param {Composition} composition - The composition.
   * @param {(asset: AssetRef) => string} where - Where the store keeps an asset on disk, to read the fonts from.
   * @returns {Promise<string>} The folder.
   */
  prepareWork = async (composition: Composition, where: (asset: AssetRef) => string): Promise<string> => {
    const prefix = path.join(tmpdir(), "quentin-render-"),
      [work, fonts] = await Promise.all([mkdtemp(prefix), readFonts(composition, where)]),
      files = await workFiles(composition, fonts);
    if (fonts.length > NONE) {
      await mkdir(path.join(work, WORK.fonts));
    }
    await Promise.all(
      Object.entries(files).map(async ([name, content]) => {
        await writeFile(path.join(work, name), content);
      }),
    );
    return work;
  };

export { WORK, chapterFile, cjkFor, highlightFile, prepareWork, rippleFile, workFiles };
export type { FontFile };
