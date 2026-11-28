/**
 * Text on the film as an ASS subtitle file, which ffmpeg draws with libass. libass shapes and
 * wraps text properly and finds a font through the system's font matching, falling back to a
 * close one when the style's font isn't installed, so a missing brand font still gives
 * readable captions instead of a failed render. One fallback fails: on macOS, libass's
 * CoreText provider picks PingFang for Chinese characters and can't open it, drawing empty
 * boxes. So Chinese and Japanese runs name a CJK family it can open (`Lettering.cjk`).
 *
 * The file's resolution is the canvas's, so every position and size here is in canvas pixels.
 * Font sizes go through `assFontSize`, since a style's size is the em and ASS's is the line.
 */
import type { Canvas, Composition, Fade, Overlay, TextStyle } from "#formats/composition";
import type { Ms, Rect } from "#formats/timeline";
import { assFontSize, lineOf } from "#renderers/fonts";
import type { FontFacts } from "#renderers/fonts";
import type { TextOverlay } from "#renderers/types";
import { assColour } from "#renderers/colour";

/** One piece of text on screen for a while: a caption (placed by its style) or text in a rect. */
interface Subtitle {
  at: Ms;
  duration: Ms;
  /** Fades in from its start and out to its end, in milliseconds. */
  fade?: Fade;
  /** Where text overlays sit: top left of the rect. Captions leave it out and use their style's box. */
  rect?: Rect;
  style: string;
  text: string;
}

/** The families that draw Chinese and Japanese characters where a style's font has none. */
interface CjkFamilies {
  chinese: string;
  /** For text with kana, so its kanji take Japanese forms. */
  japanese: string;
}

/** How text is set: on which canvas, in which styles, with which font files beside the system's. */
interface Lettering {
  canvas: Canvas;
  /** Left out where the system's own fallback finds a CJK font. */
  cjk?: CjkFamilies;
  fonts: readonly FontFacts[];
  styles: Readonly<Record<string, TextStyle>>;
}

const ALIGN_BOTTOM_CENTRE = 2,
  /** Text in a rect hangs from its top: at the left, the middle or the right. */
  ALIGN_TOP = { center: String.raw`{\an8}`, left: String.raw`{\an7}`, right: String.raw`{\an9}` },
  BACKSLASH = "\u005C",
  /** BorderStyle 4 is libass's one box behind the whole event; 1 is plain text with no outline. */
  BORDER = { box: 4, plain: 1 },
  BOX_PADDING = 0.3,
  CENTISECONDS_PER_SECOND = 100,
  /** Han, kana, CJK punctuation and full-width forms: what the CJK family draws. */
  CJK_RUN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303F\uFF00-\uFFEF]+/gu,
  DEFAULT_BOTTOM_EDGE = 0.92,
  /** Captions with no box sit in the middle 80% of the width, their bottom 8% up from the edge. */
  DEFAULT_SIDE = 0.1,
  EVENT_FORMAT = "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  HALF = 2,
  KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
  MINUTES_PER_HOUR = 60,
  MS_PER_CENTISECOND = 10,
  NONE = 0,
  SECONDS_PER_MINUTE = 60,
  STYLE_FORMAT =
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
  TRANSPARENT = "#00000000",
  TWO_DIGITS = 2,
  WORD_JOINER = "\u2060",
  /**
   * Where a caption with no box sits.
   * @param {Canvas} canvas - The canvas.
   * @returns {Rect} A band near the bottom.
   */
  defaultBox = (canvas: Canvas): Rect => {
    const bottom = Math.round(canvas.height * DEFAULT_BOTTOM_EDGE),
      side = Math.round(canvas.width * DEFAULT_SIDE);
    return { height: NONE, left: side, top: bottom, width: canvas.width - side - side };
  },
  /**
   * Text as ASS shows it literally: braces would start override tags and a backslash an
   * escape, so both are neutralised; line breaks become ASS's hard break.
   * @param {string} text - Plain text.
   * @returns {string} Safe event text.
   */
  escapeText = (text: string): string =>
    text
      .replaceAll(BACKSLASH, `${BACKSLASH}${WORD_JOINER}`)
      .replaceAll("{", String.raw`\{`)
      .replaceAll("}", String.raw`\}`)
      .replaceAll(/\r?\n/gu, String.raw`\N`),
  /**
   * A fade as ASS writes it: the fad tag, or nothing.
   * @param {Fade} [fade] - The fade; left out, none.
   * @returns {string} The tag.
   */
  fadeTag = (fade?: Fade): string => {
    const fadeIn = fade?.in ?? NONE,
      fadeOut = fade?.out ?? NONE;
    if (fadeIn === NONE && fadeOut === NONE) {
      return "";
    }
    return String.raw`{\fad(${String(Math.round(fadeIn))},${String(Math.round(fadeOut))})}`;
  },
  /**
   * A name safe inside ASS's comma-separated lines.
   * @param {string} name - A style key or font family.
   * @returns {string} The name with commas replaced.
   */
  field = (name: string): string => name.replaceAll(",", " "),
  /**
   * Whether an overlay is text.
   * @param {Overlay} overlay - Any overlay.
   * @returns {boolean} True for text.
   */
  isText = (overlay: Overlay): overlay is TextOverlay => overlay.kind === "text",
  /**
   * How a composition's text is set.
   * @param {Composition} composition - The composition.
   * @param {FontFacts[]} fonts - Its font files, read.
   * @param {CjkFamilies | null} cjk - The CJK families, or null where the system's fallback finds one.
   * @returns {Lettering} The lettering.
   */
  letteringOf = (composition: Composition, fonts: readonly FontFacts[], cjk: CjkFamilies | null): Lettering => {
    const lettering: Lettering = { canvas: composition.canvas, fonts, styles: composition.styles };
    if (cjk) {
      lettering.cjk = cjk;
    }
    return lettering;
  },
  /**
   * Two-digit time part.
   * @param {number} value - Zero or more.
   * @returns {string} Zero-padded.
   */
  pad = (value: number): string => String(value).padStart(TWO_DIGITS, "0"),
  /**
   * A time as ASS writes it.
   * @param {Ms} ms - Milliseconds on the film's clock.
   * @returns {string} H:MM:SS.cc
   */
  assTime = (ms: Ms): string => {
    const centiseconds = Math.floor(ms / MS_PER_CENTISECOND),
      seconds = Math.floor(centiseconds / CENTISECONDS_PER_SECOND),
      minutes = Math.floor(seconds / SECONDS_PER_MINUTE);
    return `${String(Math.floor(minutes / MINUTES_PER_HOUR))}:${pad(minutes % MINUTES_PER_HOUR)}:${pad(seconds % SECONDS_PER_MINUTE)}.${pad(centiseconds % CENTISECONDS_PER_SECOND)}`;
  },
  /**
   * The space kept between text and the edge of its background box.
   * @param {TextStyle} style - The style.
   * @returns {number} Pixels; 0 with no background.
   */
  padding = (style: TextStyle): number => {
    if (typeof style.background !== "string") {
      return NONE;
    }
    return Math.round(style.size * BOX_PADDING);
  },
  /**
   * The event's margins and alignment: a caption sits in the middle of its style's box, or at
   * its left side, still halfway down, when its style is aligned left (or,
   * with no box, at the bottom of a band near the canvas's foot), centred; text in a rect
   * hangs from the rect's top, at the side its style's `align` names (the left by default). All wrap at the box's sides, which libass reads from the
   * margins even when the text is positioned.
   * @param {Canvas} canvas - The canvas.
   * @param {Subtitle} subtitle - The text.
   * @param {TextStyle} style - Its style.
   * @returns {{ margins: string; prefix: string }} The three margins as the event writes them, and any alignment tag.
   */
  placement = (canvas: Canvas, subtitle: Subtitle, style: TextStyle): { margins: string; prefix: string } => {
    const inset = padding(style),
      box = subtitle.rect ?? style.box ?? defaultBox(canvas),
      sides = `${String(box.left + inset)},${String(canvas.width - box.left - box.width + inset)}`;
    if (subtitle.rect) {
      return { margins: `${sides},${String(box.top + inset)}`, prefix: ALIGN_TOP[style.align ?? "left"] };
    }
    if (style.box && style.align === "left") {
      return { margins: `${sides},0`, prefix: String.raw`{\an4\pos(${String(box.left + inset)},${String(box.top + box.height / HALF)})}` };
    }
    if (style.box) {
      return { margins: `${sides},0`, prefix: String.raw`{\an5\pos(${String(box.left + box.width / HALF)},${String(box.top + box.height / HALF)})}` };
    }
    return { margins: `${sides},${String(canvas.height - box.top - box.height + inset)}`, prefix: "" };
  },
  /**
   * One style line: the font at its size, its colour, and a box behind it when the style has
   * a background.
   * @param {string} name - The style's key.
   * @param {TextStyle} style - The style.
   * @param {FontFacts[]} fonts - The composition's font files, which set the size of theirs.
   * @returns {string} The ASS Style line.
   */
  styleLine = (name: string, style: TextStyle, fonts: readonly FontFacts[]): string => {
    const background = style.background ?? TRANSPARENT,
      border = BORDER.plain,
      size = assFontSize(style.size, lineOf(fonts, style.font));
    let borderStyle = border;
    if (typeof style.background === "string") {
      borderStyle = BORDER.box;
    }
    return `Style: ${field(name)},${field(style.font)},${String(size)},${assColour(style.color)},${assColour(style.color)},${assColour(TRANSPARENT)},${assColour(background)},0,0,0,0,100,100,0,0,${String(borderStyle)},${String(padding(style))},0,${String(ALIGN_BOTTOM_CENTRE)},0,0,0,1`;
  },
  /**
   * The style a piece of text names.
   * @param {Record<string, TextStyle>} styles - The composition's styles.
   * @param {Subtitle} subtitle - The text.
   * @returns {TextStyle} Its style.
   */
  styleOf = (styles: Readonly<Record<string, TextStyle>>, subtitle: Subtitle): TextStyle => {
    const style = styles[subtitle.style];
    if (!style) {
      throw new Error(`The text "${subtitle.text}" uses style "${subtitle.style}", which isn't defined.`);
    }
    return style;
  },
  /**
   * A text overlay as the ASS file sets it.
   * @param {TextOverlay} overlay - The text.
   * @returns {Subtitle} The subtitle.
   */
  subtitleOf = (overlay: TextOverlay): Subtitle => ({ at: overlay.at, duration: overlay.duration, rect: overlay.rect, style: overlay.style, text: overlay.text, ...(overlay.fade && { fade: overlay.fade }) }),
  /**
   * Text with each Chinese or Japanese run set in a CJK family, then back in the style's font.
   * @param {string} text - Event text, escaped.
   * @param {string} font - The style's font.
   * @param {CjkFamilies} [cjk] - The CJK families; left out, the text is unchanged.
   * @returns {string} The text with font overrides around its CJK runs.
   */
  withCjk = (text: string, font: string, cjk?: CjkFamilies): string => {
    if (!cjk) {
      return text;
    }
    let family = cjk.chinese;
    if (KANA.test(text)) {
      family = cjk.japanese;
    }
    return text.replaceAll(CJK_RUN, (run) => String.raw`{\fn${field(family)}}${run}{\fn${field(font)}}`);
  },
  /**
   * One event line.
   * @param {Lettering} lettering - The canvas, the styles and the CJK families.
   * @param {Subtitle} subtitle - The text.
   * @returns {string} The ASS Dialogue line.
   */
  eventLine = (lettering: Lettering, subtitle: Subtitle): string => {
    const style = styleOf(lettering.styles, subtitle),
      { margins, prefix } = placement(lettering.canvas, subtitle, style);
    return `Dialogue: 0,${assTime(subtitle.at)},${assTime(subtitle.at + subtitle.duration)},${field(subtitle.style)},,${margins},,${prefix}${fadeTag(subtitle.fade)}${withCjk(escapeText(subtitle.text), style.font, lettering.cjk)}`;
  },
  /**
   * A whole ASS file: the canvas as its resolution, the styles the text uses, and the text.
   * @param {Lettering} lettering - The canvas, the styles and the font files.
   * @param {Subtitle[]} subtitles - What to show, and when.
   * @returns {string} The file's contents.
   */
  assFile = (lettering: Lettering, subtitles: readonly Subtitle[]): string => {
    const { canvas, fonts, styles } = lettering,
      events = subtitles.map((subtitle) => eventLine(lettering, subtitle)),
      used = new Set(subtitles.map((subtitle) => subtitle.style)),
      header = ["[Script Info]", "ScriptType: v4.00+", `PlayResX: ${String(canvas.width)}`, `PlayResY: ${String(canvas.height)}`, "WrapStyle: 0", "ScaledBorderAndShadow: yes", "YCbCr Matrix: None"];
    return [
      ...header,
      "",
      "[V4+ Styles]",
      STYLE_FORMAT,
      ...Object.entries(styles)
        .filter(([name]) => used.has(name))
        .map(([name, style]) => styleLine(name, style, fonts)),
      "",
      "[Events]",
      EVENT_FORMAT,
      ...events,
      "",
    ].join("\n");
  },
  /**
   * The captions file: every caption in its style, placed by the style's box.
   * @param {Composition} composition - The composition.
   * @param {FontFacts[]} fonts - Its font files, read.
   * @param {CjkFamilies | null} cjk - The CJK families, or null where the system's fallback finds one.
   * @returns {string} The ASS file's contents.
   */
  captionsFile = (composition: Composition, fonts: readonly FontFacts[], cjk: CjkFamilies | null): string => assFile(letteringOf(composition, fonts, cjk), composition.captions),
  /**
   * The text overlays file: each overlay's text from the top left of its rect.
   * @param {Composition} composition - The composition.
   * @param {FontFacts[]} fonts - Its font files, read.
   * @param {CjkFamilies | null} cjk - The CJK families, or null where the system's fallback finds one.
   * @returns {string} The ASS file's contents.
   */
  textsFile = (composition: Composition, fonts: readonly FontFacts[], cjk: CjkFamilies | null): string =>
    assFile(
      letteringOf(composition, fonts, cjk),
      composition.overlays.filter((overlay) => isText(overlay)).map((overlay) => subtitleOf(overlay)),
    );

export { assFile, assTime, captionsFile, escapeText, isText, textsFile };
export type { CjkFamilies, Lettering, Subtitle };
