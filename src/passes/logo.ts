/**
 * The brand's logo as the looks place it: its size, read from the PNG itself, so a logo is
 * never squashed, and its rect at a height, keeping its shape.
 */
import type { AssetRef, Rect, Size } from "#formats/timeline";
import type { PassContext } from "#contracts/plugins";

const PNG = { height: 20, minimum: 24, signature: "\u0089PNG", width: 16 },
  START = 0,
  /**
   * A logo's size, read from its PNG header. Any other file is refused rather than guessed
   * at, since a wrong guess squashes the brand's logo on every film.
   * @param {Uint8Array} bytes - The image file.
   * @param {string} name - Its path, to name in the error.
   * @returns {Size} Its size.
   */
  imageSize = (bytes: Uint8Array, name: string): Size => {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (bytes.length < PNG.minimum || Buffer.from(bytes.subarray(START, PNG.signature.length)).toString("latin1") !== PNG.signature) {
      throw new Error(`The brand's logo ${name} isn't a PNG: Quentin reads a logo's size from PNG only, so give the brand a PNG logo.`);
    }
    return { height: view.getUint32(PNG.height), width: view.getUint32(PNG.width) };
  },
  /**
   * The brand's logo and its size, or nothing when the brand has none.
   * @param {PassContext} context - The build's context: the brand and the store its logo is in.
   * @returns {Promise<{ asset: AssetRef; size: Size } | null>} The logo, or null.
   */
  brandLogo = async (context: PassContext): Promise<{ asset: AssetRef; size: Size } | null> => {
    const { logo } = context.brand;
    if (!logo) {
      return null;
    }
    return { asset: logo, size: imageSize(await context.store.get(logo), logo.path) };
  },
  /**
   * A logo's rect at a height, keeping its shape.
   * @param {Size} size - The logo's own size.
   * @param {{ height: number; left: number; top: number }} at - Its top left and height on the canvas.
   * @returns {Rect} The rect.
   */
  logoRect = (size: Size, at: { height: number; left: number; top: number }): Rect => ({ ...at, width: Math.round((at.height * size.width) / size.height) });

export { brandLogo, imageSize, logoRect };
