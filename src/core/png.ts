/**
 * Writes PNG files from raw pixels, with nothing but zlib: enough for the masks, cursors
 * and solid shapes Quentin draws, without pulling in an image library.
 */
import { crc32, deflate } from "node:zlib";
import { promisify } from "node:util";

/** Raw pixels, row by row: one byte per pixel for grey, four (red, green, blue, alpha) for rgba. */
interface Pixels {
  format: "grey" | "rgba";
  height: number;
  pixels: Uint8Array;
  width: number;
}

const BIT_DEPTH = 8,
  FILTER = { bytes: 1, none: 0 },
  FORMAT = { grey: { bytes: 1, colourType: 0 }, rgba: { bytes: 4, colourType: 6 } },
  HEADER_LENGTH = 13,
  OFFSET = { colour: 9, depth: 8, height: 4, length: 0, width: 0 },
  SIGNATURE = Buffer.from("\u0089PNG\r\n\u001A\n", "latin1"),
  WORD = 4,
  compress = promisify(deflate),
  /**
   * One PNG chunk: length, type, data, and the CRC of type and data.
   * @param {string} type - The four-letter chunk type.
   * @param {Uint8Array} data - The chunk's contents.
   * @returns {Uint8Array} The chunk's bytes.
   */
  chunk = (type: string, data: Uint8Array): Uint8Array => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]),
      out = new Uint8Array(WORD + body.length + WORD),
      view = new DataView(out.buffer);
    view.setUint32(OFFSET.length, data.length);
    out.set(body, WORD);
    view.setUint32(WORD + body.length, crc32(body));
    return out;
  },
  /**
   * The header chunk's data: size, bit depth and colour type.
   * @param {Pixels} image - The image.
   * @returns {Uint8Array} The 13 header bytes.
   */
  header = (image: Pixels): Uint8Array => {
    const out = new Uint8Array(HEADER_LENGTH),
      view = new DataView(out.buffer);
    view.setUint32(OFFSET.width, image.width);
    view.setUint32(OFFSET.height, image.height);
    out[OFFSET.depth] = BIT_DEPTH;
    out[OFFSET.colour] = FORMAT[image.format].colourType;
    return out;
  },
  /**
   * The pixels as PNG scanlines: each row led by its filter byte (none).
   * @param {Pixels} image - The image.
   * @returns {Uint8Array} The rows, ready to compress.
   */
  scanlines = (image: Pixels): Uint8Array => {
    const row = image.width * FORMAT[image.format].bytes,
      stride = row + FILTER.bytes,
      out = new Uint8Array(stride * image.height);
    for (const line of Array.from({ length: image.height }, (_unused, index) => index)) {
      out[line * stride] = FILTER.none;
      out.set(image.pixels.subarray(line * row, line * row + row), line * stride + FILTER.bytes);
    }
    return out;
  },
  /**
   * The image, once its pixels are the right size for its width, height and format.
   * @param {Pixels} image - The image.
   * @returns {Pixels} The same image.
   */
  sized = (image: Pixels): Pixels => {
    const expected = image.width * image.height * FORMAT[image.format].bytes;
    if (image.pixels.length !== expected) {
      throw new Error(`A ${String(image.width)}×${String(image.height)} ${image.format} image needs ${String(expected)} bytes.`);
    }
    return image;
  },
  /**
   * Encodes raw pixels as a PNG file.
   * @param {Pixels} image - The pixels, row by row.
   * @returns {Promise<Uint8Array>} The PNG file's bytes.
   */
  encodePng = async (image: Pixels): Promise<Uint8Array> => {
    const data = await compress(scanlines(sized(image)));
    return Buffer.concat([SIGNATURE, chunk("IHDR", header(image)), chunk("IDAT", data), chunk("IEND", new Uint8Array())]);
  };

export { encodePng };
export type { Pixels };
