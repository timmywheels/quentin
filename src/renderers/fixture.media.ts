/**
 * How the ffmpeg media tests look at a rendered film: its streams, its pixels and its loudness.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { run, runBytes, runPrinted } from "#core/exec";
import type { Film } from "#renderers/films.media";
import type { Rect } from "#formats/timeline";
import path from "node:path";
import { renderFilm } from "#renderers/films.media";
import { tmpdir } from "node:os";

/** What ffprobe says about a film. */
interface Probe {
  chapters: { tags?: { title?: string } }[];
  format: { duration: string };
  streams: { codec_name: string; codec_type: string; height?: number; width?: number }[];
}

/** One decoded frame, three bytes a pixel. */
interface Frame {
  pixels: Buffer;
  width: number;
}

const FRAME_BYTES = 67_108_864,
  RGB = 3,
  GREEN = 1,
  NEXT = 1,
  NOTHING = 0,
  /** Neighbours whose green differs by more than this make a sharp edge. */
  EDGE = 40,
  /** A channel below this is dark. */
  DARK = 80,
  /** A channel above this is light. */
  LIGHT = 220,
  /** Where the time square sits in the footage, and so on the canvas (the footage is placed 1:1 at 240, 60). */
  CLOCK = { left: 290, top: 110 },
  RED = 0,
  BLUE = 2,
  FIRST = 0,
  SECOND = 1,
  /**
   * Renders a film in a fresh folder, looks at it, and removes the folder.
   * @param {Film} which - The film.
   * @param {(file: string) => Promise<Report>} look - What to find out about it.
   * @returns {Promise<Report>} What was found.
   */
  onFilm = async <Report>(which: Film, look: (file: string) => Promise<Report>): Promise<Report> => {
    const root = await mkdtemp(path.join(tmpdir(), "quentin-ffmpeg-media-"));
    try {
      const report = await look(await renderFilm(root, which));
      return report;
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  },
  /**
   * Whether ffprobe's JSON has the parts the tests read.
   * @param {unknown} value - The parsed JSON.
   * @returns {boolean} True when it has a format and streams.
   */
  isProbe = (value: unknown): value is Probe => typeof value === "object" && value !== null && "format" in value && "streams" in value && Array.isArray(value.streams),
  /**
   * What ffprobe says about a film.
   * @param {string} file - The film.
   * @returns {Promise<Probe>} Its format, streams and chapters.
   */
  probe = async (file: string): Promise<Probe> => {
    const stdout = await run("ffprobe", ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", "-show_chapters", file]),
      parsed: unknown = JSON.parse(stdout);
    if (!isProbe(parsed)) {
      throw new Error(`ffprobe gave no format or streams for ${file}.`);
    }
    return parsed;
  },
  /**
   * The frame a film shows at a moment, decoded.
   * @param {string} file - The film.
   * @param {number} seconds - When.
   * @returns {Promise<Frame>} The frame.
   */
  frameAt = async (file: string, seconds: number): Promise<Frame> => {
    const [pixels, { streams }] = await Promise.all([
      runBytes("ffmpeg", ["-hide_banner", "-loglevel", "error", "-ss", String(seconds), "-i", file, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: FRAME_BYTES }),
      probe(file),
    ]);
    return { pixels, width: streams.find((stream) => stream.codec_type === "video")?.width ?? NOTHING };
  },
  /**
   * One pixel's colour.
   * @param {Frame} frame - The frame.
   * @param {number} left - The column.
   * @param {number} top - The row.
   * @returns {number[]} Red, green and blue.
   */
  pixel = (frame: Frame, left: number, top: number): number[] => {
    const start = (top * frame.width + left) * RGB;
    return [...frame.pixels.subarray(start, start + RGB)];
  },
  /**
   * How many neighbouring pixels in a rect differ sharply: high for text and edges, near
   * none once blurred.
   * @param {Frame} frame - The frame.
   * @param {Rect} rect - Where to look.
   * @returns {number} Pairs of side-by-side pixels whose green differs by more than 40.
   */
  sharpness = (frame: Frame, rect: Rect): number =>
    Array.from({ length: rect.height }, (_row, down) =>
      Array.from({ length: rect.width - NEXT }, (_column, across) => {
        const here = pixel(frame, rect.left + across, rect.top + down)[GREEN] ?? NOTHING,
          next = pixel(frame, rect.left + across + NEXT, rect.top + down)[GREEN] ?? NOTHING;
        return Math.abs(here - next);
      }),
    )
      .flat()
      .filter((difference) => difference > EDGE).length,
  /**
   * How many pixels in a rect are dark.
   * @param {Frame} frame - The frame.
   * @param {Rect} rect - Where to look.
   * @returns {number} Pixels whose every channel is below 80.
   */
  darkPixels = (frame: Frame, rect: Rect): number =>
    Array.from({ length: rect.width * rect.height }, (_unused, index) => pixel(frame, rect.left + (index % rect.width), rect.top + Math.floor(index / rect.width))).filter((colour) =>
      colour.every((channel) => channel < DARK),
    ).length,
  /**
   * The loudest moment of a stretch of a film's sound.
   * @param {string} file - The film.
   * @param {number} from - Start, in seconds.
   * @param {number} seconds - How long.
   * @returns {Promise<number>} The peak, in dB (-91 is silence).
   */
  loudest = async (file: string, from: number, seconds: number): Promise<number> => {
    const { stderr } = await runPrinted("ffmpeg", ["-hide_banner", "-ss", String(from), "-t", String(seconds), "-i", file, "-vn", "-af", "volumedetect", "-f", "null", "-"]);
    return Number(/max_volume: (?<peak>-?[\d.]+) dB/u.exec(stderr)?.groups?.peak ?? Number.NaN);
  },
  /**
   * Whether a pixel is within a tolerance of a colour, channel by channel.
   * @param {Frame} frame - The frame.
   * @param {[number, number]} at - The pixel's column and row.
   * @param {[number[], number]} expected - The colour, and how far each channel may be from it.
   * @returns {boolean} True when every channel is close.
   */
  looksLike = (frame: Frame, at: [number, number], expected: [number[], number]): boolean =>
    pixel(frame, at[FIRST], at[SECOND]).every((channel, index) => Math.abs(channel - (expected[FIRST][index] ?? NOTHING)) <= expected[SECOND]),
  /**
   * The rows of a rect with ink in them: how tall what is drawn there stands.
   * @param {Frame} frame - The frame.
   * @param {Rect} rect - Where to look.
   * @returns {number} Rows holding at least one dark pixel.
   */
  inkRows = (frame: Frame, rect: Rect): number =>
    Array.from({ length: rect.height }, (_row, down) => darkPixels(frame, { height: NEXT, left: rect.left, top: rect.top + down, width: rect.width })).filter((dark) => dark > NOTHING).length,
  /**
   * How far right the ink in a rect reaches.
   * @param {Frame} frame - The frame.
   * @param {Rect} rect - Where to look.
   * @returns {number} The last column holding a dark pixel, or the rect's left edge with none.
   */
  inkRight = (frame: Frame, rect: Rect): number =>
    Math.max(rect.left, ...Array.from({ length: rect.width }, (_column, across) => rect.left + across).filter((left) => darkPixels(frame, { height: rect.height, left, top: rect.top, width: NEXT }) > NOTHING)),
  /**
   * How many pixels in a rect are near white.
   * @param {Frame} frame - The frame.
   * @param {Rect} rect - Where to look.
   * @returns {number} Pixels whose every channel is above 220.
   */
  whitePixels = (frame: Frame, rect: Rect): number =>
    Array.from({ length: rect.width * rect.height }, (_unused, index) => pixel(frame, rect.left + (index % rect.width), rect.top + Math.floor(index / rect.width))).filter(
      (colour) => (colour[RED] ?? NOTHING) > LIGHT && (colour[GREEN] ?? NOTHING) > LIGHT && (colour[BLUE] ?? NOTHING) > LIGHT,
    ).length;

export { CLOCK, darkPixels, frameAt, inkRight, inkRows, looksLike, loudest, onFilm, pixel, probe, sharpness, whitePixels };
export type { Frame, Probe };
