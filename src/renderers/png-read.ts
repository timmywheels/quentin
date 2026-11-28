/**
 * Reads PNG files into raw RGBA pixels, with nothing but zlib: enough for the screenshots a
 * surface takes (8- or 16-bit grey, RGB, palette or with alpha, not interlaced), so the guide
 * can blur what the film blurs before it publishes them.
 */
import type { Pixels } from "#core/png";
import { inflate } from "node:zlib";
import { promisify } from "node:util";

/** What the header says about the pixels. */
interface Header {
  colourType: number;
  depth: number;
  height: number;
  interlaced: boolean;
  width: number;
}

/** The chunks a decode needs. */
interface Chunks {
  data: Uint8Array[];
  header: Header | null;
  palette: Uint8Array | null;
  transparency: Uint8Array | null;
}

/** How a scanline's bytes are laid out. */
interface Layout {
  /** Bytes per pixel, at least one: what a filter looks back by. */
  bpp: number;
  /** Bytes per sample: 1, or 2 at 16 bits. */
  sample: number;
  /** Bytes per row, without its filter byte. */
  stride: number;
}

const SIGNATURE = Buffer.from("\u0089PNG\r\n\u001A\n", "latin1"),
  WORD = 4,
  CHUNK_OVERHEAD = 12,
  BITS = 8,
  OPAQUE = 255,
  NONE = 0,
  ONE = 1,
  HALF = 2,
  RGBA = 4,
  HEADER_AT = { colourType: 9, depth: 8, height: 4, interlace: 12, width: 0 },
  /** Samples per pixel by colour type: grey, RGB, palette, grey and alpha, RGBA. */
  CHANNELS: Readonly<Record<number, number>> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 },
  COLOUR = { grey: 0, greyAlpha: 4, palette: 3 },
  DEPTHS = new Set(Object.values({ eight: 8, sixteen: 16 })),
  FILTER = { average: 3, none: 0, paeth: 4, sub: 1, up: 2 },
  /** Filtered bytes add up modulo 256. */
  BYTE_RANGE = 256,
  PALETTE_ENTRY = 3,
  unzip = promisify(inflate),
  /**
   * Whether bytes start with the PNG signature.
   * @param {Uint8Array} bytes - A file.
   * @returns {boolean} True for a PNG.
   */
  isPng = (bytes: Uint8Array): boolean => SIGNATURE.every((byte, index) => bytes[index] === byte),
  /**
   * The header chunk read.
   * @param {DataView} view - The chunk's data.
   * @returns {Header} The header.
   */
  headerOf = (view: DataView): Header => ({
    colourType: view.getUint8(HEADER_AT.colourType),
    depth: view.getUint8(HEADER_AT.depth),
    height: view.getUint32(HEADER_AT.height),
    interlaced: view.getUint8(HEADER_AT.interlace) !== NONE,
    width: view.getUint32(HEADER_AT.width),
  }),
  /**
   * Keeps one chunk the decode needs.
   * @param {Chunks} chunks - What is kept so far.
   * @param {string} type - The chunk's type.
   * @param {Uint8Array} data - Its data.
   */
  keep = (chunks: Chunks, type: string, data: Uint8Array): void => {
    if (type === "IHDR") {
      chunks.header = headerOf(new DataView(data.buffer, data.byteOffset, data.byteLength));
    } else if (type === "PLTE") {
      chunks.palette = data;
    } else if (type === "tRNS") {
      chunks.transparency = data;
    } else if (type === "IDAT") {
      chunks.data.push(data);
    }
  },
  /**
   * The chunks of a PNG file, in order.
   * @param {Uint8Array} bytes - The file.
   * @returns {Chunks} The header, palette, transparency and image data.
   */
  chunksOf = (bytes: Uint8Array): Chunks => {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
      chunks: Chunks = { data: [], header: null, palette: null, transparency: null };
    let at = SIGNATURE.length;
    while (at + CHUNK_OVERHEAD <= bytes.length) {
      const length = view.getUint32(at),
        type = String.fromCodePoint(...bytes.subarray(at + WORD, at + WORD + WORD));
      keep(chunks, type, bytes.subarray(at + WORD + WORD, at + WORD + WORD + length));
      at += CHUNK_OVERHEAD + length;
    }
    return chunks;
  },
  /**
   * The scanline layout of a header this reader can read.
   * @param {Header | null} header - The header, if the file had one.
   * @returns {Layout} The layout.
   */
  layoutOf = (header: Header | null): Layout => {
    const channels = CHANNELS[header?.colourType ?? -ONE] ?? NONE,
      sample = (header?.depth ?? NONE) / BITS;
    if (!header || channels === NONE || !DEPTHS.has(header.depth) || header.interlaced || (header.colourType === COLOUR.palette && header.depth !== BITS)) {
      throw new Error("It is a PNG this reader can't read: only 8- or 16-bit, not interlaced.");
    }
    return { bpp: channels * sample, sample, stride: header.width * channels * sample };
  },
  /**
   * The Paeth predictor: whichever neighbour is closest to left + up - up-left.
   * @param {number} left - The byte to the left.
   * @param {number} up - The byte above.
   * @param {number} corner - The byte above and to the left.
   * @returns {number} The prediction.
   */
  paeth = (left: number, up: number, corner: number): number => {
    const guess = left + up - corner,
      toLeft = Math.abs(guess - left),
      toUp = Math.abs(guess - up),
      toCorner = Math.abs(guess - corner);
    if (toLeft <= toUp && toLeft <= toCorner) {
      return left;
    }
    if (toUp <= toCorner) {
      return up;
    }
    return corner;
  },
  /** What each filter predicts a byte to be from its neighbours left, up and up-left. */
  PREDICTORS: Readonly<Record<number, (left: number, up: number, corner: number) => number>> = {
    [FILTER.none]: () => NONE,
    [FILTER.sub]: (left) => left,
    [FILTER.up]: (_left, up) => up,
    [FILTER.average]: (left, up) => Math.floor((left + up) / HALF),
    [FILTER.paeth]: (left, up, corner) => paeth(left, up, corner),
  },
  /**
   * A row's predictor.
   * @param {number} filter - The row's filter type.
   * @returns {(left: number, up: number, corner: number) => number} What it predicts from a byte's neighbours.
   */
  predictor = (filter: number): ((left: number, up: number, corner: number) => number) => {
    const predict = PREDICTORS[filter];
    if (!predict) {
      throw new Error(`It has a row with an unknown filter (${String(filter)}).`);
    }
    return predict;
  },
  /**
   * A byte of the unfiltered image, or 0 off its edge.
   * @param {Uint8Array} out - The image so far.
   * @param {number} at - Where the byte would be.
   * @param {boolean} inside - Whether it is on the image.
   * @returns {number} The byte.
   */
  byteAt = (out: Uint8Array, at: number, inside: boolean): number => {
    if (!inside) {
      return NONE;
    }
    return out[at] ?? NONE;
  },
  /**
   * Undoes one row's filter, in place in the output.
   * @param {{ data: Uint8Array; out: Uint8Array }} buffers - The inflated rows, and the image being written.
   * @param {Layout} layout - The scanline layout.
   * @param {number} row - Which row.
   */
  unfilterRow = (buffers: { data: Uint8Array; out: Uint8Array }, layout: Layout, row: number): void => {
    const { data, out } = buffers,
      { bpp, stride } = layout,
      from = row * (stride + ONE),
      to = row * stride,
      predict = predictor(data[from] ?? NONE);
    for (let index = 0; index < stride; index += ONE) {
      const left = byteAt(out, to + index - bpp, index >= bpp),
        up = byteAt(out, to + index - stride, row > NONE),
        corner = byteAt(out, to + index - stride - bpp, row > NONE && index >= bpp);
      out[to + index] = ((data[from + ONE + index] ?? NONE) + predict(left, up, corner)) % BYTE_RANGE;
    }
  },
  /**
   * One pixel as red, green, blue and alpha, from its samples (the high byte of each at 16 bits).
   * @param {Chunks} chunks - The palette and transparency, for a palette image.
   * @param {number} colourType - The header's colour type.
   * @param {number[]} samples - The pixel's samples.
   * @returns {number[]} Its four channels.
   */
  rgbaOf = (chunks: Chunks, colourType: number, samples: readonly number[]): number[] => {
    const [first = NONE, second = NONE, third = NONE, fourth = OPAQUE] = samples;
    if (colourType === COLOUR.palette) {
      const entry = first * PALETTE_ENTRY;
      return [chunks.palette?.[entry] ?? NONE, chunks.palette?.[entry + ONE] ?? NONE, chunks.palette?.[entry + HALF] ?? NONE, chunks.transparency?.[first] ?? OPAQUE];
    }
    if (colourType === COLOUR.grey) {
      return [first, first, first, OPAQUE];
    }
    if (colourType === COLOUR.greyAlpha) {
      return [first, first, first, second];
    }
    return [first, second, third, fourth];
  },
  /**
   * The unfiltered image as RGBA pixels.
   * @param {Chunks} chunks - The header, palette and transparency.
   * @param {Uint8Array} raw - The unfiltered rows.
   * @param {Layout} layout - The scanline layout.
   * @returns {Pixels} The image.
   */
  toRgba = (chunks: Chunks, raw: Uint8Array, layout: Layout): Pixels => {
    const { colourType = NONE, height = NONE, width = NONE } = chunks.header ?? {},
      pixels = new Uint8Array(width * height * RGBA),
      count = layout.bpp / layout.sample,
      samples = Array.from({ length: count }, () => NONE);
    for (let pixel = 0; pixel < width * height; pixel += ONE) {
      for (let index = 0; index < count; index += ONE) {
        samples[index] = raw[pixel * layout.bpp + index * layout.sample] ?? NONE;
      }
      pixels.set(rgbaOf(chunks, colourType, samples), pixel * RGBA);
    }
    return { format: "rgba", height, pixels, width };
  },
  /**
   * Reads a PNG file.
   * @param {Uint8Array} bytes - The file.
   * @returns {Promise<Pixels>} Its pixels as RGBA, row by row.
   */
  decodePng = async (bytes: Uint8Array): Promise<Pixels> => {
    if (!isPng(bytes)) {
      throw new Error("It isn't a PNG.");
    }
    const chunks = chunksOf(bytes),
      layout = layoutOf(chunks.header),
      rows = chunks.header?.height ?? NONE,
      data = new Uint8Array(await unzip(Buffer.concat(chunks.data))),
      out = new Uint8Array(layout.stride * rows);
    if (data.length < (layout.stride + ONE) * rows) {
      throw new Error("Its image data is cut short.");
    }
    for (let row = 0; row < rows; row += ONE) {
      unfilterRow({ data, out }, layout, row);
    }
    return toRgba(chunks, out, layout);
  };

export { decodePng };
