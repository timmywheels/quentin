/**
 * What the ffmpeg media tests film: synthetic footage whose every frame shows the time it was
 * recorded (a grey square, 25 levels brighter each second), a composition using every part of
 * the format, and smaller ones for the mask, the camera, a clip past the footage's end and a
 * brand font.
 */
import type { AssetRef, Timeline } from "#formats/timeline";
import { framedFilm, storeWindow } from "#renderers/framed.media";
import type { Composition } from "#formats/composition";
import type { Framed } from "#renderers/framed.media";
import type { Store } from "#contracts/plugins";
import { encodePng } from "#core/png";
import { ffmpeg } from "#renderers/ffmpeg";
import { folderStore } from "#core/store";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { run } from "#core/exec";

/** The films the tests render. */
type Film = "font" | "framed" | "gif" | "long" | "masked" | "mp4" | "nofont" | "webm" | "zoom";

/** What the films are made from. */
interface Assets {
  /** Courier New renamed "QuentinTest", so no font on the machine answers to its name. */
  brand: AssetRef;
  footage: AssetRef;
  logo: AssetRef;
  mask: AssetRef;
  tone: AssetRef;
  window: Framed;
}

const BRAND_FONT = "QuentinTest",
  /** A font every Mac has, and a name of the same length no machine has, to rename it to. */
  COURIER = { file: "/System/Library/Fonts/Supplemental/Courier New.ttf", name: "Courier New" },
  /** The mask: a disc as wide as the footage's square rect. */
  DISC = 300,
  /** How long the made footage runs. */
  FOOTAGE_MS = 10_000,
  FULL = 255,
  HALF = 2,
  /** How much brighter the time square gets each second of footage. */
  LEVELS_PER_SECOND = 25,
  /**
   * The long film's clip starts this long before the footage ends and asks for this long past
   * it; then it holds the footage at `held` for `hold`.
   */
  LONG = { after: 3000, before: 2000, held: 5000, hold: 1000 },
  MISSING = -1,
  NEXT = 1,
  NOTHING = 0,
  WHITE = 255,
  /**
   * A string's bytes as an sfnt name table stores it: one a character (Mac) or UTF-16BE (Windows).
   * @param {string} text - The string.
   * @returns {Buffer[]} Both encodings.
   */
  encodings = (text: string): Buffer[] => [Buffer.from(text, "latin1"), Buffer.from(text, "utf16le").swap16()],
  /**
   * Courier New with every copy of its name replaced by "QuentinTest", which is as long, so
   * the file's layout is untouched and only a font folder can supply it.
   * @returns {Promise<Uint8Array>} The renamed font.
   */
  brandFont = async (): Promise<Uint8Array> => {
    const font = await readFile(COURIER.file),
      [from, to] = [encodings(COURIER.name), encodings(BRAND_FONT)];
    for (const [index, old] of from.entries()) {
      let at = font.indexOf(old);
      while (at !== MISSING) {
        to[index]?.copy(font, at);
        at = font.indexOf(old, at + NEXT);
      }
    }
    return font;
  },
  /**
   * A seven-second film using every part of a composition: clips at normal speed and double,
   * a hold, a 2× zoom, the cursor with a click, a highlight, a redaction, an image, a title in
   * a font that doesn't exist, a caption, a chapter each side of the hold and a tone.
   * @param {Assets} assets - From makeAssets.
   * @returns {Composition} The composition.
   */
  everything = (assets: Assets): Composition => ({
    audio: [{ asset: assets.tone, at: 1000, kind: "voice" }],
    canvas: { background: "#F4F4F2", fps: 30, height: 1080, width: 1920 },
    captions: [{ at: 500, duration: 2500, style: "caption", text: "Name and phone number are all you need." }],
    chapters: [
      { at: 0, title: "Open the form" },
      { at: 3000, title: "Fill it in; save" },
    ],
    cursor: [
      { at: 0, left: 960, top: 540 },
      { at: 1000, left: 1400, top: 300 },
      { at: 1200, down: true, left: 1400, top: 300 },
      { at: 1350, left: 1400, top: 300 },
      { at: 3000, left: 600, top: 800 },
    ],
    duration: 7000,
    footage: { asset: assets.footage, rect: { height: 900, left: 240, top: 60, width: 1440 } },
    overlays: [
      { at: 5000, duration: 2000, kind: "camera", rect: { height: 450, left: 600, top: 285, width: 720 } },
      { at: 1000, duration: 1000, kind: "highlight", rect: { height: 100, left: 1300, top: 250, width: 200 } },
      { at: 0, duration: 7000, kind: "redact", rect: { height: 200, left: 300, top: 500, width: 400 } },
      { asset: assets.logo, at: 0, duration: 7000, kind: "image", rect: { height: 100, left: 1800, top: 960, width: 100 } },
      { at: 0, duration: 7000, kind: "text", rect: { height: 56, left: 240, top: 4, width: 1000 }, style: "title", text: "Add a customer" },
    ],
    source: { timeline: assets.footage },
    styles: {
      caption: { background: "#141414E6", box: { height: 110, left: 288, top: 965, width: 1344 }, color: "#FFFFFF", font: "Inter", size: 40 },
      title: { color: "#1A1A1A", font: "No Such Font Anywhere", size: 40 },
    },
    version: 1,
    video: [
      { at: 0, from: 500, to: 2500 },
      { at: 2000, duration: 1000, hold: 2500 },
      { at: 3000, from: 3000, rate: 2, to: 7000 },
      { at: 5000, from: 7000, to: 9000 },
    ],
  }),
  /**
   * A round mask: white inside the disc, black outside.
   * @param {Store} store - Where to keep it.
   * @returns {Promise<AssetRef>} The mask in the store.
   */
  makeMask = async (store: Store): Promise<AssetRef> => {
    const radius = DISC / HALF,
      disc = Uint8Array.from({ length: DISC * DISC }, (_unused, index) => Number(Math.hypot((index % DISC) - radius, Math.floor(index / DISC) - radius) < radius) * WHITE),
      mask = await store.put("mask.png", await encodePng({ format: "grey", height: DISC, pixels: disc, width: DISC }));
    return mask;
  },
  /**
   * Makes ten seconds of 1440×900 test footage with the time square in its top left corner,
   * and a two-second tone.
   * @param {string} root - The store's folder.
   * @param {Store} store - The store.
   * @returns {Promise<Omit<Assets, "brand" | "mask" | "window">>} The footage, a red logo and the tone, in the store.
   */
  makeMedia = async (root: string, store: Store): Promise<Omit<Assets, "brand" | "mask" | "window">> => {
    const footage = path.join(root, "made-footage.mp4"),
      tone = path.join(root, "made-tone.m4a"),
      clock = `nullsrc=s=100x100:r=25:d=10,format=rgb24,geq=r='T*${String(LEVELS_PER_SECOND)}':g='T*${String(LEVELS_PER_SECOND)}':b='T*${String(LEVELS_PER_SECOND)}'`;
    await Promise.all([
      run("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=1440x900:r=25:d=10", "-f", "lavfi", "-i", clock, "-filter_complex", "[0][1]overlay=0:0", "-c:v", "libx264", "-pix_fmt", "yuv420p", footage]),
      run("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=2", "-c:a", "aac", tone]),
    ]);
    return {
      footage: await store.take("footage.mp4", footage),
      logo: await store.put("logo.png", await encodePng({ format: "rgba", height: 1, pixels: Uint8Array.of(FULL, NOTHING, NOTHING, FULL), width: 1 })),
      tone: await store.take("tone.m4a", tone),
    };
  },
  /**
   * A small composition with its footage seen through a round mask, on a dark canvas.
   * @param {Assets} assets - The assets.
   * @returns {Composition} The masked composition.
   */
  maskedFilm = (assets: Assets): Composition => ({
    ...everything(assets),
    audio: [],
    canvas: { background: "#202020", fps: 15, height: 360, width: 640 },
    captions: [],
    chapters: [],
    cursor: [],
    duration: 2000,
    footage: { asset: assets.footage, mask: assets.mask, rect: { height: DISC, left: 170, top: 30, width: DISC } },
    overlays: [],
    video: [{ at: 0, from: 1000, to: 3000 }],
  }),
  /**
   * "Hiiii" set at a 100px em in the brand font, black on white, with the font file brought
   * along or not.
   * @param {Assets} assets - The assets.
   * @param {boolean} bring - Whether the composition brings the font file.
   * @returns {Composition} The composition.
   */
  fontFilm = (assets: Assets, bring: boolean): Composition => {
    const film: Composition = {
      ...maskedFilm(assets),
      canvas: { background: "#FFFFFF", fps: 10, height: 200, width: 800 },
      duration: 1000,
      footage: { asset: assets.footage, rect: { height: 45, left: 720, top: 155, width: 72 } },
      overlays: [{ at: 0, duration: 1000, kind: "text", rect: { height: 160, left: 20, top: 20, width: 680 }, style: "brand", text: "Hiiii" }],
      styles: { brand: { color: "#000000", font: BRAND_FONT, size: 100 } },
      video: [{ at: 0, from: 0, to: 1000 }],
    };
    if (bring) {
      return { ...film, fonts: [assets.brand] };
    }
    return film;
  },
  /**
   * Six seconds of film: a clip that starts 2s before the footage ends and asks for 3s past it,
   * then a second's hold on the footage's fifth second, which must still start at 5s.
   * @param {Assets} assets - The assets.
   * @returns {Composition} The composition.
   */
  longFilm = (assets: Assets): Composition => ({
    ...maskedFilm(assets),
    canvas: { fps: 10, height: 450, width: 720 },
    duration: LONG.before + LONG.after + LONG.hold,
    footage: { asset: assets.footage, rect: { height: 450, left: 0, top: 0, width: 720 } },
    video: [
      { at: 0, from: FOOTAGE_MS - LONG.before, to: FOOTAGE_MS + LONG.after },
      { at: LONG.before + LONG.after, duration: LONG.hold, hold: LONG.held },
    ],
  }),
  /**
   * The brand font, in the store.
   * @param {Store} store - The store.
   * @returns {Promise<AssetRef>} The font.
   */
  storeBrand = async (store: Store): Promise<AssetRef> => {
    const font = await store.put("fonts/brand.ttf", await brandFont());
    return font;
  },
  /**
   * Every asset the films use, in the store.
   * @param {string} root - The store's folder.
   * @param {Store} store - The store.
   * @returns {Promise<Assets>} The assets.
   */
  makeAssets = async (root: string, store: Store): Promise<Assets> => {
    const [media, mask, brand, window] = await Promise.all([makeMedia(root, store), makeMask(store), storeBrand(store), storeWindow(store)]);
    return { ...media, brand, mask, window };
  },
  /**
   * Three seconds of footage half size on a 960×540 canvas, zoomed 2× on part of it from 1s to
   * 3s (all the way in from 1.7s to 2.3s), with a still cursor in that part, and a caption and
   * a red image both over the footage.
   * @param {Assets} assets - The assets.
   * @returns {Composition} The composition.
   */
  zoomFilm = (assets: Assets): Composition => ({
    ...maskedFilm(assets),
    canvas: { background: "#F4F4F2", fps: 15, height: 540, width: 960 },
    captions: [{ at: 0, duration: 3000, style: "caption", text: "Name and phone number" }],
    cursor: [{ at: 0, left: 400, top: 250 }],
    duration: 3000,
    footage: { asset: assets.footage, rect: { height: 450, left: 120, top: 45, width: 720 } },
    overlays: [
      { at: 1000, duration: 2000, kind: "camera", rect: { height: 225, left: 300, top: 150, width: 360 } },
      { asset: assets.logo, at: 0, duration: 3000, kind: "image", rect: { height: 60, left: 760, top: 300, width: 60 } },
    ],
    styles: { caption: { background: "#141414", box: { height: 60, left: 120, top: 380, width: 720 }, color: "#FFFFFF", font: "Helvetica", size: 24 } },
    video: [{ at: 0, from: 1000, to: 4000 }],
  }),
  /** Each film's composition and format. */
  FILMS: Record<Film, (assets: Assets) => { composition: Composition; format: string }> = {
    font: (assets) => ({ composition: fontFilm(assets, true), format: "mp4" }),
    framed: (assets) => ({ composition: framedFilm(maskedFilm(assets), assets.window, assets.logo), format: "mp4" }),
    gif: (assets) => ({ composition: everything(assets), format: "gif" }),
    long: (assets) => ({ composition: longFilm(assets), format: "mp4" }),
    masked: (assets) => ({ composition: maskedFilm(assets), format: "mp4" }),
    mp4: (assets) => ({ composition: everything(assets), format: "mp4" }),
    nofont: (assets) => ({ composition: fontFilm(assets, false), format: "mp4" }),
    webm: (assets) => ({ composition: everything(assets), format: "webm" }),
    zoom: (assets) => ({ composition: zoomFilm(assets), format: "mp4" }),
  },
  /**
   * Makes the assets and renders one film.
   * @param {string} root - An empty folder for the store.
   * @param {Film} which - The film.
   * @returns {Promise<string>} The film's path.
   */
  renderFilm = async (root: string, which: Film): Promise<string> => {
    const store = folderStore(root),
      { composition, format } = FILMS[which](await makeAssets(root, store)),
      timeline: Timeline = {
        end: FOOTAGE_MS,
        events: [],
        goal: "",
        id: which,
        outcome: "",
        recordedAt: "",
        result: { reached: true },
        screens: {},
        surface: { kind: "browser", viewport: { height: 900, width: 1440 } },
        version: 1,
      },
      film = await ffmpeg().render({ composition, timeline }, format, store);
    return store.path(film);
  };

export { BRAND_FONT, LEVELS_PER_SECOND, renderFilm };
export type { Film };
