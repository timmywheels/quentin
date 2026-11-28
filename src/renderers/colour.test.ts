import { assColour, ffmpegColour } from "#renderers/colour";
import { describe, expect, it } from "vitest";

describe(ffmpegColour, () => {
  it("writes 0xRRGGBBAA, opaque when no alpha is given", { timeout: 1000 }, () => {
    expect.assertions(2);
    expect(ffmpegColour("#F4F4F2")).toBe("0xF4F4F2FF");
    expect(ffmpegColour("#14141480")).toBe("0x14141480");
  });
});

describe(assColour, () => {
  it("writes blue first with alpha counted from opaque", { timeout: 1000 }, () => {
    expect.assertions(2);
    expect(assColour("#FFC21A")).toBe("&H001AC2FF");
    expect(assColour("#141414E6")).toBe("&H19141414");
  });
});
