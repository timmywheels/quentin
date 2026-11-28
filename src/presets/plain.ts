/**
 * The plain look: the footage as large as fits above a caption band, the captions in that
 * band so they never cover the app, the cursor, a camera that zooms in where the work
 * happens, and clicks highlighted. With `window`, the footage sits in a browser window on a
 * backdrop instead of filling the space above the band, with the brand's logo and the film's
 * title above it when asked. With `outro`, an end card follows the film.
 */
import type { Canvas, TextStyle } from "#formats/composition";
import type { Pass, Preset } from "#contracts/plugins";
import { browserWindow, hasHeader, windowFrame } from "#passes/browser-window";
import type { MarkOptions } from "#presets/marks";
import type { OutroOptions } from "#passes/outro";
import type { Rect } from "#formats/timeline";
import type { WindowOptions } from "#passes/browser-window";
import { cut } from "#passes/cut";
import { marks } from "#presets/marks";
import { narrate } from "#passes/narrate";
import { outro } from "#passes/outro";
import { voice } from "#passes/voice";

/** Changes to the caption style. `background: null` takes its box away, for type straight on the canvas. */
type CaptionLook = Partial<Omit<TextStyle, "background" | "box">> & { background?: string | null };

/** How a plain film looks, and how its clicks and camera mark the footage. */
interface PlainOptions extends MarkOptions {
  /** The film's size; default 1920×1080 at 30fps. */
  canvas?: Canvas;
  /**
   * Changes to the caption style: its `font` (a family, or a font's full name such as
   * "Inter SemiBold" for one weight), `size`, `color` or `background`. The band places it.
   */
  caption?: CaptionLook;
  /**
   * An end card after the film: the brand's logo with `lines` under it in the caption's font,
   * on the window's background, for `ms` (default 3000).
   */
  outro?: Omit<OutroOptions, "background">;
  /**
   * Puts the footage in a browser window on a backdrop, with an address bar; left out, the
   * footage fills the space. `logo` and `title` add a header above the window.
   */
  window?: WindowOptions;
}

/*
 * The caption band's height and the caption's type as shares of the canvas's height (150px and
 * 46px on 1080), so any canvas gets the same look and a line reads on a phone.
 */
const BAND = { height: 0.139, size: 0.0426 },
  CANVAS: Canvas = { background: "#F4F4F2", fps: 30, height: 1080, width: 1920 },
  DARK = "#141414",
  ORIGIN = 0,
  /** The header title's size and the end card's lines' as shares of the caption's. */
  SHARE = { outro: 1, title: 0.75 },
  /**
   * The window's background, for an end card to match it.
   * @param {WindowOptions | undefined} window - The window, if any.
   * @returns {Pick<OutroOptions, "background">} Its background, or nothing.
   */
  backgroundOf = (window: WindowOptions | undefined): Pick<OutroOptions, "background"> => {
    const background = window?.background;
    if (typeof background === "string" || Array.isArray(background)) {
      return { background };
    }
    return {};
  },
  /**
   * The band along the bottom of a canvas that captions own.
   * @param {Canvas} canvas - The canvas.
   * @returns {Rect} The band, in canvas pixels.
   */
  bandOf = (canvas: Canvas): Rect => {
    const height = Math.round(canvas.height * BAND.height);
    return { height, left: ORIGIN, top: canvas.height - height, width: canvas.width };
  },
  /**
   * The header's title and the end card's lines, in the caption's font: its colour when it
   * stands on the canvas, dark when the caption has a box of its own.
   * @param {TextStyle} caption - The caption's style.
   * @returns {Record<string, TextStyle>} The "title" and "outro" styles.
   */
  brandStyles = (caption: TextStyle): Record<string, TextStyle> => {
    let color = DARK;
    if (typeof caption.background !== "string") {
      ({ color } = caption);
    }
    return {
      outro: { align: "center", color, font: caption.font, size: Math.round(caption.size * SHARE.outro) },
      title: { align: "right", color, font: caption.font, size: Math.round(caption.size * SHARE.title) },
    };
  },
  /**
   * The caption style for a canvas: white type on a dark box, centred in the band.
   * @param {Canvas} canvas - The canvas.
   * @returns {TextStyle} The style.
   */
  captionStyle = (canvas: Canvas): TextStyle => ({
    background: DARK,
    box: bandOf(canvas),
    color: "#FFFFFF",
    font: "Inter",
    size: Math.round(canvas.height * BAND.size),
  }),
  /**
   * Where the footage goes: the space above the band, or a window in it.
   * @param {Canvas} canvas - The canvas.
   * @param {WindowOptions | undefined} window - The window, if the footage sits in one.
   * @returns {Rect} The cut's frame.
   */
  frameOf = (canvas: Canvas, window: WindowOptions | undefined): Rect => {
    const above = { height: canvas.height - bandOf(canvas).height, left: ORIGIN, top: ORIGIN, width: canvas.width };
    if (window) {
      return windowFrame(above, canvas, hasHeader(window));
    }
    return above;
  },
  /**
   * The caption style for a canvas, with a look's changes.
   * @param {Canvas} canvas - The canvas.
   * @param {CaptionLook} [look] - The changes; none by default.
   * @returns {TextStyle} The style.
   */
  lookedCaption = (canvas: Canvas, look: CaptionLook = {}): TextStyle => {
    const { background, ...rest } = look,
      { background: dark, ...bare } = { ...captionStyle(canvas), ...rest };
    if (background === null) {
      return bare;
    }
    return { ...bare, background: background ?? dark ?? DARK };
  },
  /**
   * The plain preset.
   * @param {PlainOptions} [options] - The canvas, the caption's look, the window and the end card.
   * @returns {Preset} The preset.
   */
  plain = (options: PlainOptions = {}): Preset => {
    const canvas = options.canvas ?? CANVAS,
      caption = lookedCaption(canvas, options.caption),
      framed: Pass[] = [],
      styles = { caption, ...brandStyles(caption) },
      frame = frameOf(canvas, options.window);
    if (options.window) {
      framed.push(browserWindow(options.window));
    }
    if (options.outro) {
      framed.push(outro({ ...options.outro, ...backgroundOf(options.window) }));
    }
    return { name: "plain", passes: [narrate(), voice(), cut({ canvas, frame, styles }), ...marks(options), ...framed] };
  };

export { plain };
export type { CaptionLook, PlainOptions };
