import { crc32, deflate } from "node:zlib";
import { describe, expect, it } from "vitest";
import { decodePng } from "#renderers/png-read";
import { encodePng } from "#core/png";
import { promisify } from "node:util";

/** A PNG to build by hand: its header fields, its rows of raw samples, and its extra chunks. */
interface Made {
  colourType: number;
  depth: number;
  extra?: [string, Uint8Array][];
  filters: number[];
  interlace?: number;
  rows: number[][];
  width: number;
}

const UINT32_BYTES = 4,
  IHDR_BYTES = 13,
  BYTE_RANGE = 256,
  SIGNATURE = Buffer.from("\u0089PNG\r\n\u001A\n", "latin1"),
  zip = promisify(deflate),
  /**
   * One chunk's bytes.
   * @param {string} type - Its type.
   * @param {Uint8Array} data - Its data.
   * @returns {Buffer} Length, type, data and CRC.
   */
  chunk = (type: string, data: Uint8Array): Buffer => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]),
      length = Buffer.alloc(UINT32_BYTES),
      crc = Buffer.alloc(UINT32_BYTES);
    length.writeUInt32BE(data.length);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  },
  /**
   * The Paeth predictor, as the PNG spec writes it.
   * @param {number} left - Left.
   * @param {number} up - Up.
   * @param {number} corner - Up-left.
   * @returns {number} The prediction.
   */
  paeth = (left: number, up: number, corner: number): number => {
    const guess = left + up - corner,
      [toLeft, toUp, toCorner] = [Math.abs(guess - left), Math.abs(guess - up), Math.abs(guess - corner)];
    if (toLeft <= toUp && toLeft <= toCorner) {
      return left;
    }
    if (toUp <= toCorner) {
      return up;
    }
    return corner;
  },
  /**
   * A row filtered the way an encoder would.
   * @param {number[]} row - Raw bytes.
   * @param {number[]} above - The raw row above (zeros for the first).
   * @param {{ bpp: number; filter: number }} how - Bytes per pixel, and the filter.
   * @returns {number[]} The filter byte, then the filtered bytes.
   */
  filterRow = (row: number[], above: number[], how: { bpp: number; filter: number }): number[] => [
    how.filter,
    ...row.map((byte, index) => {
      const left = row[index - how.bpp] ?? 0,
        up = above[index] ?? 0,
        corner = above[index - how.bpp] ?? 0,
        predictions = [0, left, up, Math.floor((left + up) / 2), paeth(left, up, corner)];
      return (byte - (predictions[how.filter] ?? 0) + BYTE_RANGE) % BYTE_RANGE;
    }),
  ],
  /**
   * A PNG built by hand.
   * @param {Made} made - What it holds.
   * @returns {Promise<Uint8Array>} The file.
   */
  makePng = async (made: Made): Promise<Uint8Array> => {
    const header = Buffer.alloc(IHDR_BYTES),
      bpp = Math.max(1, Math.floor((made.rows[0]?.length ?? 0) / made.width)),
      filtered = Uint8Array.from(made.rows.flatMap((row, index) => filterRow(row, made.rows[index - 1] ?? [], { bpp, filter: made.filters[index] ?? 0 }))),
      data = await zip(filtered);
    header.writeUInt32BE(made.width, 0);
    header.writeUInt32BE(made.rows.length, UINT32_BYTES);
    header.set([made.depth, made.colourType, 0, 0, made.interlace ?? 0], 8);
    return Buffer.concat([SIGNATURE, chunk("IHDR", header), ...(made.extra ?? []).map(([type, extra]) => chunk(type, extra)), chunk("IDAT", data), chunk("IEND", new Uint8Array())]);
  };

describe(decodePng, () => {
  it("reads back the RGBA and grey PNGs Quentin writes", async () => {
    expect.assertions(2);
    const pixels = Uint8Array.from({ length: 3 * 2 * 4 }, (_byte, index) => (index * 37) % BYTE_RANGE),
      grey = Uint8Array.of(0, 128, 255, 7);
    await expect(decodePng(await encodePng({ format: "rgba", height: 2, pixels, width: 3 }))).resolves.toStrictEqual({ format: "rgba", height: 2, pixels, width: 3 });
    await expect(decodePng(await encodePng({ format: "grey", height: 2, pixels: grey, width: 2 })).then((image) => [...image.pixels])).resolves.toStrictEqual([
      0, 0, 0, 255, 128, 128, 128, 255, 255, 255, 255, 255, 7, 7, 7, 255,
    ]);
  }, 5000);

  it("undoes every row filter in an RGB screenshot: none, sub, up, average and Paeth", async () => {
    expect.assertions(1);
    const rows = Array.from({ length: 5 }, (_row, top) => Array.from({ length: 4 * 3 }, (_byte, index) => (top * 53 + index * 29 + ((index * top) % 7) * 31) % BYTE_RANGE)),
      file = await makePng({ colourType: 2, depth: 8, filters: [0, 1, 2, 3, 4], rows, width: 4 }),
      expected = rows.flatMap((row) => Array.from({ length: 4 }, (_pixel, index) => [...row.slice(index * 3, index * 3 + 3), 255]).flat());
    await expect(decodePng(file).then((image) => [...image.pixels])).resolves.toStrictEqual(expected);
  }, 5000);

  it("reads palette colours with their transparency, grey with alpha, and the high byte of 16-bit samples", async () => {
    expect.assertions(3);
    const palette = await makePng({ colourType: 3, depth: 8, extra: [["PLTE", Uint8Array.of(10, 20, 30, 40, 50, 60)], ["tRNS", Uint8Array.of(0)]], filters: [0], rows: [[1, 0]], width: 2 }),
      greyAlpha = await makePng({ colourType: 4, depth: 8, filters: [1], rows: [[9, 90, 200, 100]], width: 2 }),
      deep = await makePng({ colourType: 2, depth: 16, filters: [2], rows: [[1, 2, 3, 4, 5, 6]], width: 1 });
    await expect(decodePng(palette).then((image) => [...image.pixels])).resolves.toStrictEqual([40, 50, 60, 255, 10, 20, 30, 0]);
    await expect(decodePng(greyAlpha).then((image) => [...image.pixels])).resolves.toStrictEqual([9, 9, 9, 90, 200, 200, 200, 100]);
    await expect(decodePng(deep).then((image) => [...image.pixels])).resolves.toStrictEqual([1, 3, 5, 255]);
  }, 5000);

  it("refuses a file that isn't a PNG, an interlaced one, and one whose data is cut short", async () => {
    expect.assertions(3);
    await expect(decodePng(new TextEncoder().encode("named screenshot"))).rejects.toThrow("It isn't a PNG.");
    await expect(decodePng(await makePng({ colourType: 2, depth: 8, filters: [0], interlace: 1, rows: [[1, 2, 3]], width: 1 }))).rejects.toThrow("It is a PNG this reader can't read: only 8- or 16-bit, not interlaced.");
    await expect(decodePng(await makePng({ colourType: 2, depth: 8, filters: [0], rows: [[1, 2, 3]], width: 2 }))).rejects.toThrow("Its image data is cut short.");
  }, 5000);
});
