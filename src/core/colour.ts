/**
 * Colours as compositions write them: CSS hex (#RGB, #RRGGBB or #RRGGBBAA), read into
 * channels. Passes that draw images and the renderers that hand colours to ffmpeg and ASS
 * all read them here, so a colour means the same everywhere.
 */

/** A colour's channels, each 0 to 255. Alpha 255 is opaque. */
interface Rgba {
  alpha: number;
  blue: number;
  green: number;
  red: number;
}

const BYTE_DIGITS = 2,
  CHANNEL = { alpha: 6, blue: 4, green: 2, red: 0 },
  HEX = 16,
  HEX_COLOUR = /^#(?:[\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/iu,
  SHORT_DIGITS = 3,
  /**
   * A colour's hex digits, eight of them: short forms doubled, a missing alpha opaque.
   * @param {string} colour - #RGB, #RRGGBB or #RRGGBBAA.
   * @returns {string} RRGGBBAA.
   */
  digits = (colour: string): string => {
    const hex = colour.replace("#", "");
    if (!HEX_COLOUR.test(colour)) {
      throw new Error(`"${colour}" isn't a colour Quentin can draw: write it as hex, like #1A1A1A or #1A1A1ACC.`);
    }
    if (hex.length === SHORT_DIGITS) {
      return `${hex.replaceAll(/./gu, "$&$&")}FF`;
    }
    return hex.padEnd(CHANNEL.alpha + BYTE_DIGITS, "F");
  },
  /**
   * Reads a CSS hex colour.
   * @param {string} colour - #RGB, #RRGGBB or #RRGGBBAA.
   * @returns {Rgba} Its channels.
   */
  parseColour = (colour: string): Rgba => {
    const hex = digits(colour),
      channel = (start: number): number => Number.parseInt(hex.slice(start, start + BYTE_DIGITS), HEX);
    return { alpha: channel(CHANNEL.alpha), blue: channel(CHANNEL.blue), green: channel(CHANNEL.green), red: channel(CHANNEL.red) };
  };

export { parseColour };
export type { Rgba };
