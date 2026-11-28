import { TYPICAL_LINE, assFontSize, fontFacts, lineOf } from "#renderers/fonts";
import { describe, expect, it } from "vitest";

/** A name record: its id, and whether it is stored the Mac way (one byte a character). */
interface Name {
  id: number;
  mac: boolean;
  text: string;
}

/** What a made font says about itself. */
interface Made {
  names: Name[];
  unitsPerEm: number;
  winAscent: number;
  winDescent: number;
}

const HEAD_AT = 60,
  OS2_AT = 116,
  NAME_AT = 196,
  /**
   * A name's bytes as its platform stores them.
   * @param {Name} name - The name.
   * @returns {Buffer} One byte a character on a Mac, UTF-16BE otherwise.
   */
  nameBytes = (name: Name): Buffer => {
    if (name.mac) {
      return Buffer.from(name.text, "latin1");
    }
    return Buffer.from(name.text, "utf16le").swap16();
  },
  /**
   * Writes the sfnt header and the table directory: OS/2, head and name, in tag order.
   * @param {Uint8Array} bytes - The file.
   * @param {DataView} view - A view of it.
   */
  writeDirectory = (bytes: Uint8Array, view: DataView): void => {
    view.setUint32(0, 0x00_01_00_00);
    view.setUint16(4, 3);
    for (const [index, [tag, at]] of ([["OS/2", OS2_AT], ["head", HEAD_AT], ["name", NAME_AT]] as const).entries()) {
      bytes.set(Buffer.from(tag, "latin1"), 12 + 16 * index);
      view.setUint32(12 + 16 * index + 8, at);
    }
  },
  /**
   * The platform a name record says it is from.
   * @param {Name} name - The name.
   * @returns {number} 1 for Mac, 3 for Windows.
   */
  platformOf = (name: Name): number => {
    if (name.mac) {
      return 1;
    }
    return 3;
  },
  /**
   * Writes one name record: platform, encoding, language, name id, length and offset.
   * @param {DataView} view - The file.
   * @param {number} at - Where the record starts.
   * @param {number[]} fields - Its six fields.
   */
  writeRecord = (view: DataView, at: number, fields: readonly number[]): void => {
    for (const [index, field] of fields.entries()) {
      view.setUint16(at + 2 * index, field);
    }
  },
  /**
   * Writes the name table: its header, a record per name, and the names' bytes after them.
   * @param {Uint8Array} bytes - The file.
   * @param {DataView} view - A view of it.
   * @param {Name[]} names - The names.
   */
  writeNames = (bytes: Uint8Array, view: DataView, names: readonly Name[]): void => {
    const start = 6 + 12 * names.length;
    view.setUint16(NAME_AT + 2, names.length);
    view.setUint16(NAME_AT + 4, start);
    let offset = 0;
    for (const [index, name] of names.entries()) {
      const text = nameBytes(name);
      writeRecord(view, NAME_AT + 6 + 12 * index, [platformOf(name), 0, 0, name.id, text.length, offset]);
      bytes.set(text, NAME_AT + start + offset);
      offset += text.length;
    }
  },
  /**
   * A font file with only the tables libass's sizing reads (head, OS/2 and name), laid out as
   * a real TrueType sfnt.
   * @param {Made} font - What it says about itself.
   * @returns {Uint8Array} The file.
   */
  makeFont = (font: Made): Uint8Array => {
    const length = 6 + 12 * font.names.length + Buffer.concat(font.names.map((name) => nameBytes(name))).length,
      bytes = new Uint8Array(NAME_AT + length),
      view = new DataView(bytes.buffer);
    writeDirectory(bytes, view);
    view.setUint16(HEAD_AT + 18, font.unitsPerEm);
    view.setUint16(OS2_AT + 74, font.winAscent);
    view.setUint16(OS2_AT + 76, font.winDescent);
    writeNames(bytes, view, font.names);
    return bytes;
  },
  brand = makeFont({
    names: [
      { id: 1, mac: false, text: "Brand Sans" },
      { id: 2, mac: false, text: "Regular" },
      { id: 4, mac: true, text: "Brand Sans Regular" },
      { id: 16, mac: false, text: "Brand Sans" },
    ],
    unitsPerEm: 1000,
    winAscent: 950,
    winDescent: 250,
  }),
  /**
   * The brand font with another file signature, as a collection or a WOFF starts.
   * @param {string} tag - The four-letter signature.
   * @returns {Uint8Array} The changed copy.
   */
  signed = (tag: string): Uint8Array => {
    const copy = Uint8Array.from(brand);
    copy.set(Buffer.from(tag, "latin1"), 0);
    return copy;
  };

describe(fontFacts, () => {
  it("reads a font's family, full and typographic names, lower case, and its line in ems from usWinAscent + usWinDescent", () => {
    expect.assertions(1);
    expect(fontFacts(brand)).toStrictEqual({ line: 1.2, names: ["brand sans", "brand sans regular"] });
  }, 1000);

  it("gives nothing for a file that isn't a single font: a collection, a WOFF, or too short to be one", () => {
    expect.assertions(3);
    expect(fontFacts(signed("ttcf"))).toBeNull();
    expect(fontFacts(signed("wOFF"))).toBeNull();
    expect(fontFacts(brand.slice(0, 8))).toBeNull();
  }, 1000);
});

describe("fontFacts on a damaged file", () => {
  it("gives nothing for a font cut short, whose directory, OS/2 table or names run past the end", () => {
    expect.assertions(3);
    expect(fontFacts(brand.slice(0, 40))).toBeNull();
    expect(fontFacts(brand.slice(0, OS2_AT + 50))).toBeNull();
    expect(fontFacts(brand.slice(0, -4))).toBeNull();
  }, 1000);
});

describe(assFontSize, () => {
  it("turns a CSS-like em size into the line size libass draws by", () => {
    expect.assertions(2);
    // Courier New: (1705 + 615) / 2048 em. A 100px em is a 113.28px line.
    expect(assFontSize(100, 2320 / 2048)).toBe(113.28);
    expect(assFontSize(40, TYPICAL_LINE)).toBe(48);
  }, 1000);
});

describe(lineOf, () => {
  it("takes the line of the composition's font a style names, and a typical one for any other", () => {
    expect.assertions(2);
    const fonts = [{ line: 1.13, names: ["courier new"] }];
    expect(lineOf(fonts, "Courier New")).toBe(1.13);
    expect(lineOf(fonts, "Inter")).toBe(TYPICAL_LINE);
  }, 1000);
});
