import { assFile, assTime, captionsFile, escapeText, textsFile } from "#renderers/ass";
import { describe, expect, it } from "vitest";
import type { Composition } from "#formats/composition";
import type { Lettering } from "#renderers/ass";
import { composition as example } from "#formats/examples/add-customer";

const canvas = { fps: 30, height: 1080, width: 1920 },
  caption = { background: "#141414E6", box: { height: 120, left: 288, top: 880, width: 1344 }, color: "#FFFFFF", font: "Inter", size: 40 },
  cjk = { chinese: "Hiragino Sans GB", japanese: "Hiragino Sans" },
  /** Courier New's line: usWinAscent 1705 + usWinDescent 615 over 2048 units to the em. */
  courier = { line: 2320 / 2048, names: ["courier new"] },
  /**
   * The lines of one section of an ASS file.
   * @param {string} file - The file.
   * @param {string} prefix - How the lines start ("Style:", "Dialogue:").
   * @returns {string[]} The matching lines.
   */
  linesOf = (file: string, prefix: string): string[] => file.split("\n").filter((line) => line.startsWith(prefix)),
  /**
   * The text of each event of an ASS file.
   * @param {string} file - The file.
   * @returns {string[]} What comes after the event's fields.
   */
  textsOf = (file: string): string[] => linesOf(file, "Dialogue:").map((line) => line.split(",,").at(-1) ?? ""),
  /**
   * A caption in Inter, set with some lettering.
   * @param {string} text - The caption.
   * @param {Partial<Lettering>} extra - The CJK families, if any.
   * @returns {string[]} The event's text.
   */
  say = (text: string, extra: Partial<Lettering>): string[] =>
    textsOf(assFile({ canvas, fonts: [], styles: { caption: { color: "#FFFFFF", font: "Inter", size: 40 } }, ...extra }, [{ at: 0, duration: 1000, style: "caption", text }]));

describe(assTime, () => {
  it("writes hours, minutes, seconds and hundredths", { timeout: 1000 }, () => {
    expect.assertions(2);
    expect(assTime(2650)).toBe("0:00:02.65");
    expect(assTime(3_723_456)).toBe("1:02:03.45");
  });
});

describe(escapeText, () => {
  it("keeps braces and backslashes literal and turns line breaks into hard breaks", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(escapeText("Type {name}\nthen C:\u005Cnew")).toBe(`${String.raw`Type \{name\}\Nthen C:`}\u005C\u2060new`);
  });
});

describe(assFile, () => {
  it("sets the canvas as the resolution and draws captions in one box in the middle of their style's box", { timeout: 1000 }, () => {
    expect.hasAssertions();
    const file = assFile({ canvas, fonts: [], styles: { caption } }, [{ at: 800, duration: 1850, style: "caption", text: "Start from your customer list." }]);
    expect(file).toContain("PlayResX: 1920\nPlayResY: 1080\n");
    // BorderStyle 4 is one box behind the event in BackColour; the glyph outline is transparent.
    // A 40px em is Fontsize 48: a font we have no file for is taken as a 1.2 em line.
    expect(linesOf(file, "Style:")).toStrictEqual(["Style: caption,Inter,48,&H00FFFFFF,&H00FFFFFF,&HFF000000,&H19141414,0,0,0,0,100,100,0,0,4,12,0,2,0,0,0,1"]);
    // Margins: the box's sides plus padding, where it wraps; it sits on the box's middle (288 + 672, 880 + 60).
    expect(linesOf(file, "Dialogue:")).toStrictEqual([String.raw`Dialogue: 0,0:00:00.80,0:00:02.65,caption,,300,300,0,,{\an5\pos(960,940)}Start from your customer list.`]);
    expect(file.at(-1)).toBe("\n");
  });

  it("draws a caption aligned left at its box's left side, still halfway down", { timeout: 1000 }, () => {
    expect.assertions(1);
    const file = assFile({ canvas, fonts: [], styles: { caption: { ...caption, align: "left" } } }, [{ at: 800, duration: 1850, style: "caption", text: "Start from your customer list." }]);
    // The box's left (288) plus padding (12); its middle (880 + 60).
    expect(linesOf(file, "Dialogue:")).toStrictEqual([String.raw`Dialogue: 0,0:00:00.80,0:00:02.65,caption,,300,300,0,,{\an4\pos(300,940)}Start from your customer list.`]);
  });

  it("sets text in a rect from its top left, plain when its style has no background", { timeout: 1000 }, () => {
    expect.assertions(2);
    const file = assFile({ canvas, fonts: [], styles: { title: { color: "#1A1A1A", font: "Brand, Bold", size: 48 } } }, [
      { at: 0, duration: 2000, rect: { height: 80, left: 100, top: 40, width: 600 }, style: "title", text: "Add a customer" },
    ]);
    expect(linesOf(file, "Style:")).toStrictEqual(["Style: title,Brand  Bold,57.6,&H001A1A1A,&H001A1A1A,&HFF000000,&HFF000000,0,0,0,0,100,100,0,0,1,0,0,2,0,0,0,1"]);
    expect(linesOf(file, "Dialogue:")).toStrictEqual([String.raw`Dialogue: 0,0:00:00.00,0:00:02.00,title,,100,1220,40,,{\an7}Add a customer`]);
  });

  it("places a caption whose style has no box in a band near the bottom", { timeout: 1000 }, () => {
    expect.assertions(1);
    const file = assFile({ canvas, fonts: [], styles: { caption: { color: "#FFFFFF", font: "Inter", size: 40 } } }, [{ at: 0, duration: 1000, style: "caption", text: "Hi" }]);
    expect(linesOf(file, "Dialogue:")).toStrictEqual(["Dialogue: 0,0:00:00.00,0:00:01.00,caption,,192,192,86,,Hi"]);
  });

  it("sizes text in a font the composition brings by that font's own line, matching its name in any case", { timeout: 1000 }, () => {
    expect.assertions(1);
    const file = assFile({ canvas, fonts: [courier], styles: { caption: { color: "#FFFFFF", font: "COURIER NEW", size: 40 }, title: { color: "#1A1A1A", font: "Courier New", size: 100 } } }, [
      { at: 0, duration: 1000, style: "title", text: "Hi" },
      { at: 0, duration: 1000, style: "caption", text: "Hi" },
    ]);
    expect(linesOf(file, "Style:").map((line) => line.split(",").slice(0, 3).join(","))).toStrictEqual(["Style: caption,COURIER NEW,45.31", "Style: title,Courier New,113.28"]);
  });

  it("names text whose style isn't defined", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(() => assFile({ canvas, fonts: [], styles: {} }, [{ at: 0, duration: 1000, style: "lower-third", text: "Omar" }])).toThrow('The text "Omar" uses style "lower-third", which isn\'t defined.');
  });
});

describe("assFile with CJK families", () => {
  it("sets Chinese runs in the Chinese family, then back in the style's font", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(say("Add 新客户。Done", { cjk })).toStrictEqual([String.raw`Add {\fnHiragino Sans GB}新客户。{\fnInter}Done`]);
  });

  it("sets text with kana in the Japanese family, so its kanji take Japanese forms", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(say("顧客を追加 Omar", { cjk })).toStrictEqual([String.raw`{\fnHiragino Sans}顧客を追加{\fnInter} Omar`]);
  });

  it("leaves the text alone with no CJK families, where the system's fallback finds one", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(say("Add 新客户", {})).toStrictEqual(["Add 新客户"]);
  });
});

describe("captionsFile and textsFile", () => {
  it("take the captions and the text overlays from a composition, each with only the styles it uses", { timeout: 1000 }, () => {
    expect.hasAssertions();
    const composition: Composition = {
        ...example,
        overlays: [...example.overlays, { at: 0, duration: 7525, kind: "text", rect: { height: 60, left: 96, top: 20, width: 800 }, style: "title", text: "Customers" }],
        styles: { ...example.styles, title: { color: "#1A1A1A", font: "Inter", size: 48 } },
      },
      captions = captionsFile(composition, [], null),
      texts = textsFile(composition, [], null);
    expect(linesOf(captions, "Dialogue:")).toHaveLength(5);
    expect(linesOf(captions, "Style:").map((line) => line.split(",")[0])).toStrictEqual(["Style: caption"]);
    expect(linesOf(texts, "Dialogue:")).toStrictEqual([String.raw`Dialogue: 0,0:00:00.00,0:00:07.52,title,,96,1024,20,,{\an7}Customers`]);
    expect(linesOf(texts, "Style:").map((line) => line.split(",")[0])).toStrictEqual(["Style: title"]);
  });
});

describe("assFile's alignment and fades", () => {
  it("hangs text centred or against the right of its rect when its style says, and fades it as asked", { timeout: 1000 }, () => {
    expect.assertions(1);
    const rect = { height: 80, left: 100, top: 40, width: 600 },
      file = assFile({ canvas, fonts: [], styles: { end: { align: "right", color: "#000000", font: "Inter", size: 40 }, middle: { align: "center", color: "#000000", font: "Inter", size: 40 } } }, [
        { at: 0, duration: 2000, fade: { in: 600 }, rect, style: "middle", text: "Try it free" },
        { at: 0, duration: 2000, fade: { out: 150 }, rect, style: "end", text: "Add a customer" },
      ]);
    expect(linesOf(file, "Dialogue:")).toStrictEqual([
      String.raw`Dialogue: 0,0:00:00.00,0:00:02.00,middle,,100,1220,40,,{\an8}{\fad(600,0)}Try it free`,
      String.raw`Dialogue: 0,0:00:00.00,0:00:02.00,end,,100,1220,40,,{\an9}{\fad(0,150)}Add a customer`,
    ]);
  });
});
