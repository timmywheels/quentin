/**
 * Comparing a moment of footage with a screenshot, for the tests that check a surface's
 * clock against its footage's: both are shrunk to a small grey thumbnail by ffmpeg and
 * compared pixel by pixel.
 */
import { runBytes } from "#core/exec";

const SIDE = 48,
  MS_PER_SECOND = 1000,
  DECIMALS = 3,
  NONE = 0,
  ONE = 1,
  /**
   * The arguments that seek to a moment of a video, or none for an image.
   * @param {number | null} ms - The moment, or null.
   * @returns {string[]} ffmpeg's input options.
   */
  seekTo = (ms: number | null): string[] => {
    if (ms === null) {
      return [];
    }
    return ["-ss", (Math.max(NONE, ms) / MS_PER_SECOND).toFixed(DECIMALS)];
  },
  /**
   * A small grey thumbnail of a picture, or of one moment of a video.
   * @param {string} file - An image or a video.
   * @param {number | null} ms - For a video, the moment on its clock; null for an image.
   * @returns {Promise<Uint8Array>} SIDE × SIDE grey pixels.
   */
  thumbnail = async (file: string, ms: number | null): Promise<Uint8Array> => {
    const scale = `scale=${String(SIDE)}:${String(SIDE)},format=gray`,
      bytes = await runBytes("ffmpeg", ["-v", "error", ...seekTo(ms), "-i", file, "-frames:v", "1", "-vf", scale, "-f", "rawvideo", "-"]);
    if (bytes.length !== SIDE * SIDE) {
      throw new Error(`${file} has no frame at ${String(ms)}ms.`);
    }
    return bytes;
  },
  /**
   * How different two thumbnails are: the mean difference of their pixels, from 0 to 255.
   * @param {Uint8Array} left - One thumbnail.
   * @param {Uint8Array} right - The other.
   * @returns {number} The difference.
   */
  difference = (left: Uint8Array, right: Uint8Array): number => {
    let total = NONE;
    for (const [index, value] of left.entries()) {
      total += Math.abs(value - (right[index] ?? NONE));
    }
    return total / Math.max(left.length, ONE);
  },
  /**
   * Which of two screenshots a moment of footage looks like.
   * @param {string} footage - The video.
   * @param {number} ms - The moment, on the footage's clock.
   * @param {{ first: string; second: string }} shots - The two screenshots.
   * @returns {Promise<"first" | "second">} The closer one.
   */
  looksLike = async (footage: string, ms: number, shots: { first: string; second: string }): Promise<"first" | "second"> => {
    const [frame, first, second] = await Promise.all([thumbnail(footage, ms), thumbnail(shots.first, null), thumbnail(shots.second, null)]);
    if (difference(frame, first) <= difference(frame, second)) {
      return "first";
    }
    return "second";
  };

export { looksLike };
