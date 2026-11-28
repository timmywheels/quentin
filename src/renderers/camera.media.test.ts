import { describe, expect, it } from "vitest";
import { frameAt, looksLike, onFilm, whitePixels } from "#renderers/fixture.media";
import type { Frame } from "#renderers/fixture.media";

const BACKGROUND = [244, 244, 242],
  CAPTION_BOX = [20, 20, 20],
  /* The zoom film: footage at 120, 45 (720 by 450), zoomed 2× on 300, 150 (360 by 225), all the
     way in from 1.7s to 2.3s. The cursor's tip at 400, 250 lands at 120 + 2 × 100, 45 + 2 × 100. */
  CURSOR = { height: 24, left: 398, top: 248, width: 18 },
  RED = [255, 0, 0],
  ZOOMED_CURSOR = { height: 47, left: 316, top: 243, width: 34 },
  /**
   * Whether the chrome is where it was put: the canvas beside the footage, the caption's box and
   * the red image, both over the footage.
   * @param {Frame} frame - The frame.
   * @returns {Record<string, boolean>} One entry each.
   */
  chrome = (frame: Frame): Record<string, boolean> => ({
    background: looksLike(frame, [40, 270], [BACKGROUND, 4]),
    // The caption's box is centred in its style's (380 to 440): dark just above and below its words.
    caption: looksLike(frame, [338, 392], [CAPTION_BOX, 8]) && looksLike(frame, [338, 427], [CAPTION_BOX, 8]),
    image: looksLike(frame, [790, 330], [RED, 8]),
  }),
  /**
   * The zoom film before the zoom (0.5s) and all the way in (2s).
   * @param {string} file - The film.
   * @returns {Promise<Record<string, unknown>>} The chrome at each, and the cursor: shown
   * unzoomed before, not yet where the zoom takes it, gone from its unzoomed spot during, and
   * there instead, over three times as big.
   */
  lookAtZoom = async (file: string): Promise<Record<string, unknown>> => {
    const [before, during] = await Promise.all([frameAt(file, 0.5), frameAt(file, 2)]),
      cursor = whitePixels(before, CURSOR);
    return {
      before: chrome(before),
      cursor: [cursor > 20, whitePixels(before, ZOOMED_CURSOR), whitePixels(during, CURSOR), whitePixels(during, ZOOMED_CURSOR) > 3 * cursor],
      during: chrome(during),
    };
  };

describe("ffmpeg's camera", () => {
  it("zooms the footage and the cursor on it, and leaves the canvas, the caption and an image over the footage where they were", async () => {
    expect.assertions(1);
    await expect(onFilm("zoom", lookAtZoom)).resolves.toStrictEqual({
      before: { background: true, caption: true, image: true },
      cursor: [true, 0, 0, true],
      during: { background: true, caption: true, image: true },
    });
  }, 120_000);
});
