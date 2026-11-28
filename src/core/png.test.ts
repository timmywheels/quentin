import { describe, expect, it } from "vitest";
import { encodePng } from "#core/png";
import { inflate } from "node:zlib";
import { promisify } from "node:util";

const SIGNATURE = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A],
  expand = promisify(inflate);

describe(encodePng, () => {
  it("writes a PNG whose header and pixels read back", async () => {
    expect.assertions(4);
    const png = Buffer.from(await encodePng({ format: "grey", height: 2, pixels: Uint8Array.of(1, 2, 3, 4, 5, 6), width: 3 })),
      dataLength = png.readUInt32BE(33);
    expect([...png.subarray(0, 8)]).toStrictEqual(SIGNATURE);
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toStrictEqual([3, 2]);
    expect(png.subarray(37, 41).toString("latin1")).toBe("IDAT");
    // Each row comes back led by its filter byte.
    expect([...(await expand(png.subarray(41, 41 + dataLength)))]).toStrictEqual([0, 1, 2, 3, 0, 4, 5, 6]);
  }, 1000);

  it("refuses pixels that don't fit the size", async () => {
    expect.assertions(1);
    await expect(encodePng({ format: "rgba", height: 1, pixels: new Uint8Array(3), width: 1 })).rejects.toThrow(
      "A 1×1 rgba image needs 4 bytes.",
    );
  }, 1000);
});
