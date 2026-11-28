/**
 * Text sizes as libass draws them. A style's size is CSS-like: the height of the font's em
 * box in canvas pixels. libass reads an ASS Fontsize as the height of the font's whole line
 * instead (the OS/2 table's usWinAscent + usWinDescent; libass's ass_face_set_size asks
 * FreeType for that "real" height), which is taller than the em by a factor each font sets.
 * So the size is multiplied by that factor: read from the font's file when the composition
 * brings it (a brand font), and a typical UI font's otherwise.
 */

/** What libass needs to know about one font file. */
interface FontFacts {
  /** The names a style may call it by, lower case: family, typographic family and full name. */
  names: string[];
  /** The line libass sizes by, in ems: (usWinAscent + usWinDescent) / unitsPerEm. */
  line: number;
}

const BYTE = 1,
  LONG = 4,
  /** The tags a single font file starts with: TrueType outlines (1.0 and Apple's "true") and CFF outlines ("OTTO"). */
  SFNT_VERSIONS = new Set(["\u0000\u0001\u0000\u0000", "true", "OTTO"]),
  START = 0,
  TABLE_COUNT_AT = 4,
  DIRECTORY_AT = 12,
  DIRECTORY_ENTRY = 16,
  TABLE_OFFSET_AT = 8,
  UNITS_PER_EM_AT = 18,
  WIN_ASCENT_AT = 74,
  WIN_DESCENT_AT = 76,
  NAME_COUNT_AT = 2,
  NAME_STRINGS_AT = 4,
  NAME_RECORDS_AT = 6,
  NAME_RECORD = 12,
  RECORD = { length: 8, nameId: 6, offset: 10, platform: 0 },
  /** What libass matches a Fontname on. */
  NAME_ID = { family: 1, full: 4, typographic: 16 },
  NAME_IDS = new Set(Object.values(NAME_ID)),
  /** Apple's platform stores names in Mac Roman; Unicode (0) and Windows (3) in UTF-16BE. */
  MAC_PLATFORM = 1,
  /** Inter's line is 1.21 em, Roboto's 1.2, Arial's 1.12: a font we can't read is taken as 1.2. */
  TYPICAL_LINE = 1.2,
  DECIMALS = 2,
  UTF16 = new TextDecoder("utf-16be"),
  LATIN = new TextDecoder("latin1"),
  /**
   * Four bytes read as a tag.
   * @param {DataView} view - The font file.
   * @param {number} at - Where the tag starts.
   * @returns {string} The tag.
   */
  tagAt = (view: DataView, at: number): string => String.fromCodePoint(...Array.from({ length: LONG }, (_char, char) => view.getUint8(at + char * BYTE))),
  /**
   * Where each table of an sfnt starts, by tag.
   * @param {DataView} view - The font file.
   * @returns {Map<string, number>} Table offsets by tag ("head", "OS/2", "name").
   */
  tables = (view: DataView): Map<string, number> => {
    const count = view.getUint16(TABLE_COUNT_AT);
    return new Map(
      Array.from({ length: count }, (_entry, index) => {
        const at = DIRECTORY_AT + index * DIRECTORY_ENTRY;
        return [tagAt(view, at), view.getUint32(at + TABLE_OFFSET_AT)];
      }),
    );
  },
  /**
   * A single font file's tables; none for anything else (a collection, WOFF, not a font).
   * @param {DataView} view - The file.
   * @returns {Map<string, number>} Table offsets by tag.
   */
  sfntTables = (view: DataView): Map<string, number> => {
    if (view.byteLength < DIRECTORY_AT || !SFNT_VERSIONS.has(tagAt(view, START))) {
      return new Map();
    }
    return tables(view);
  },
  /**
   * The names in a font's name table that a style can match on, lower case.
   * @param {DataView} view - The font file.
   * @param {number} table - Where the name table starts.
   * @returns {string[]} The names, without repeats.
   */
  namesOf = (view: DataView, table: number): string[] => {
    const strings = table + view.getUint16(table + NAME_STRINGS_AT),
      records = Array.from({ length: view.getUint16(table + NAME_COUNT_AT) }, (_record, index) => table + NAME_RECORDS_AT + index * NAME_RECORD),
      names = records
        .filter((at) => NAME_IDS.has(view.getUint16(at + RECORD.nameId)))
        .map((at) => {
          const bytes = new Uint8Array(view.buffer, view.byteOffset + strings + view.getUint16(at + RECORD.offset), view.getUint16(at + RECORD.length));
          if (view.getUint16(at + RECORD.platform) === MAC_PLATFORM) {
            return LATIN.decode(bytes);
          }
          return UTF16.decode(bytes);
        });
    return [...new Set(names.map((name) => name.toLowerCase()))];
  },
  /**
   * What libass needs from a font file, read on trust: an offset past the end throws.
   * @param {DataView} view - A TrueType or OpenType font file.
   * @returns {FontFacts | null} Its facts, or null when it isn't a single sfnt font or lacks the tables.
   */
  readFacts = (view: DataView): FontFacts | null => {
    const found = sfntTables(view),
      head = found.get("head") ?? null,
      os2 = found.get("OS/2") ?? null,
      name = found.get("name") ?? null;
    if (head === null || os2 === null || name === null) {
      return null;
    }
    return { line: (view.getUint16(os2 + WIN_ASCENT_AT) + view.getUint16(os2 + WIN_DESCENT_AT)) / view.getUint16(head + UNITS_PER_EM_AT), names: namesOf(view, name) };
  },
  /**
   * What libass needs from a font file: its names and its line height in ems.
   * @param {Uint8Array} bytes - A TrueType or OpenType font file.
   * @returns {FontFacts | null} Its facts, or null for a file that isn't a single sfnt font
   * (a collection, WOFF), lacks the tables, or is cut short (a table or name past its end).
   */
  fontFacts = (bytes: Uint8Array): FontFacts | null => {
    try {
      return readFacts(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    } catch (error) {
      if (error instanceof RangeError) {
        return null;
      }
      throw error;
    }
  },
  /**
   * The ASS Fontsize that draws a style's em at its CSS-like size.
   * @param {number} size - The em's height in canvas pixels.
   * @param {number} line - The font's line in ems, as libass sizes it.
   * @returns {number} The Fontsize, to two decimals.
   */
  assFontSize = (size: number, line: number): number => Number((size * line).toFixed(DECIMALS)),
  /**
   * A font's line in ems, by the name a style calls it: from the composition's font files
   * when one has that name, a typical UI font's otherwise.
   * @param {FontFacts[]} fonts - The composition's font files, read.
   * @param {string} font - The style's font.
   * @returns {number} The line in ems.
   */
  lineOf = (fonts: readonly FontFacts[], font: string): number => fonts.find((facts) => facts.names.includes(font.toLowerCase()))?.line ?? TYPICAL_LINE;

export { TYPICAL_LINE, assFontSize, fontFacts, lineOf };
export type { FontFacts };
