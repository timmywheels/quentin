import { describe, expect, it } from "vitest";
import { parseColour } from "#core/colour";

describe(parseColour, () => {
  it("reads short, long and translucent hex", { timeout: 1000 }, () => {
    expect.hasAssertions();
    expect(parseColour("#fa0")).toStrictEqual({ alpha: 255, blue: 0, green: 170, red: 255 });
    expect(parseColour("#141414")).toStrictEqual({ alpha: 255, blue: 20, green: 20, red: 20 });
    expect(parseColour("#141414E6")).toStrictEqual({ alpha: 230, blue: 20, green: 20, red: 20 });
  });

  it("names the colour it can't read and how to write one", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(() => parseColour("white")).toThrow('"white" isn\'t a colour Quentin can draw: write it as hex, like #1A1A1A or #1A1A1ACC.');
  });
});
