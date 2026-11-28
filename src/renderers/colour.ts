/**
 * Colours as compositions write them (CSS hex: #RGB, #RRGGBB or #RRGGBBAA), turned into
 * what ffmpeg and ASS subtitles each expect. ASS stores blue first and counts alpha the
 * other way round (00 is opaque), which is easy to get wrong in one place and right in another.
 */
import { parseColour } from "#core/colour";

const BYTE_DIGITS = 2,
  HEX = 16,
  OPAQUE = 255,
  /**
   * Two hex digits for a channel.
   * @param {number} value - 0 to 255.
   * @returns {string} Uppercase hex, zero-padded.
   */
  byte = (value: number): string => value.toString(HEX).toUpperCase().padStart(BYTE_DIGITS, "0"),
  /**
   * A colour as an ASS style takes it.
   * @param {string} colour - A CSS hex colour.
   * @returns {string} &HAABBGGRR, with alpha 00 opaque.
   */
  assColour = (colour: string): string => {
    const { alpha, blue, green, red } = parseColour(colour);
    return `&H${byte(OPAQUE - alpha)}${byte(blue)}${byte(green)}${byte(red)}`;
  },
  /**
   * A colour as ffmpeg's filters take it.
   * @param {string} colour - A CSS hex colour.
   * @returns {string} 0xRRGGBBAA.
   */
  ffmpegColour = (colour: string): string => {
    const { alpha, blue, green, red } = parseColour(colour);
    return `0x${byte(red)}${byte(green)}${byte(blue)}${byte(alpha)}`;
  };

export { assColour, ffmpegColour };
