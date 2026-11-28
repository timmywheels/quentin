import { describe, expect, it } from "vitest";
import { frameAt, inkRight, inkRows, onFilm } from "#renderers/fixture.media";

/* "Hiiii" in the brand font (Courier New renamed) from 20, 20 at a 100px em. Courier New's
   capitals stand 1170 of its 2048 units, so the H is 57 pixels tall; its five letters are each
   0.6 em wide. */
const TEXT = { height: 150, left: 0, top: 0, width: 700 },
  FIRST_LETTER = { height: 150, left: 20, top: 0, width: 50 },
  /**
   * How tall the first letter stands and how far the text reaches.
   * @param {string} file - The film.
   * @returns {Promise<{ height: number; right: number }>} The H's height in rows, and the text's last inked column.
   */
  lookAtText = async (file: string): Promise<{ height: number; right: number }> => {
    const frame = await frameAt(file, 0.5);
    return { height: inkRows(frame, FIRST_LETTER), right: inkRight(frame, TEXT) };
  };

describe("ffmpeg's text", () => {
  it("sets text in a font the composition brings, at its CSS-like size: the em is the size", async () => {
    expect.assertions(2);
    const { height, right } = await onFilm("font", lookAtText);
    expect(Math.abs(height - 57)).toBeLessThanOrEqual(1);
    // Five monospaced letters 60 pixels apart from 20: the last ends near 310.
    expect(right).toBeGreaterThan(290);
  }, 120_000);

  it("falls back to a font the machine has when the composition doesn't bring the one a style names", async () => {
    expect.assertions(1);
    // A proportional fallback sets "iiii" narrow, so the text ends far short of Courier's.
    const { right } = await onFilm("nofont", lookAtText);
    expect(right).toBeLessThan(250);
  }, 120_000);
});
