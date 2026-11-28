import { chromeOf, drawWindow } from "#passes/window-chrome";
import { describe, expect, it } from "vitest";
import { frameAt, looksLike, onFilm, pixel } from "#renderers/fixture.media";
import { decodePng } from "#renderers/png-read";

const BAR = [246, 246, 246],
  /** In the red image beside the window. */
  CARD_AT: [number, number] = [90, 250],
  /** The footage's bottom left corner, which the mask rounds off. */
  CORNER: [number, number] = [241, 958],
  EDGE: [number, number] = [290, 74],
  HIGHLIGHT = [255, 194, 26],
  RED = [255, 0, 0],
  /* The framed film: footage 1:1 at 240, 60 (1440×900) on a 1920×1080 light blue backdrop, a highlight
     on the time square from 0.5s to 1.5s whose outline's top edge runs along row 74. */
  BACKDROP = [199, 210, 254],
  /**
   * What the backdrop alone shows at the footage's rounded-off corner.
   * @returns {Promise<number[]>} The backdrop's red, green and blue there.
   */
  backdropAtCorner = async (): Promise<number[]> => {
    const canvas = { fps: 30, height: 1080, width: 1920 },
      drawn = await drawWindow(chromeOf({ height: 900, left: 240, top: 60, width: 1440 }, canvas), canvas, "#C7D2FE"),
      image = await decodePng(drawn.backdrop),
      at = (CORNER[1] * image.width + CORNER[0]) * 4;
    return [...image.pixels.subarray(at, at + 3)];
  },
  /**
   * The framed film's window, and its highlight before, while and after it fades in, and once gone.
   * @param {string} file - The film.
   * @returns {Promise<Record<string, unknown>>} What each shows.
   */
  lookAtFramed = async (file: string): Promise<Record<string, unknown>> => {
    const [before, fading, full, after, corner, cardHalf] = await Promise.all([frameAt(file, 0.4), frameAt(file, 0.61), frameAt(file, 1), frameAt(file, 1.7), backdropAtCorner(), frameAt(file, 1.25)]),
      halfway = pixel(fading, ...EDGE)[0] ?? 0,
      // The backdrop's green is 210 and red's 0: halfway through its fade, the image's green is between.
      cardGreen = pixel(cardHalf, ...CARD_AT)[1] ?? 0;
    return {
      card: [looksLike(full, CARD_AT, [BACKDROP, 6]), cardGreen > 40 && cardGreen < 160, looksLike(after, CARD_AT, [RED, 30])],
      highlight: [looksLike(before, EDGE, [HIGHLIGHT, 40]), halfway > 60 && halfway < 220, looksLike(full, EDGE, [HIGHLIGHT, 40]), looksLike(after, EDGE, [HIGHLIGHT, 40])],
      window: [looksLike(full, [20, 540], [BACKDROP, 6]), looksLike(full, [1600, 30], [BAR, 6]), looksLike(full, CORNER, [corner, 10])],
    };
  };

describe("ffmpeg's window and highlights", () => {
  it("lays the footage in its window on the backdrop, rounded at the bottom, fades a highlight in and out, and fades an image in", { timeout: 120_000 }, async () => {
    expect.assertions(1);
    await expect(onFilm("framed", lookAtFramed)).resolves.toStrictEqual({
      // Not there at its start, partly there halfway through fading in, all there once in.
      card: [true, true, true],
      // Not there before, partly there halfway through fading in, all there, gone after.
      highlight: [false, true, true, false],
      // The backdrop beside the window, the title bar above the footage, and the backdrop through the rounded corner.
      window: [true, true, true],
    });
  });
});
