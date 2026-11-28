/**
 * The phone stage: a phone's screen on the left third of a wide canvas, rounded like the
 * phone and framed by one (bezel, side buttons, shadow), with the brand's logo, the film's
 * title and the captions in the column beside it.
 * There is no pointer: a phone is tapped, so taps show where they land and nothing glides.
 * It takes the brand's look the way `plain()` does: a backdrop, the caption's type (the
 * title follows it), how taps and the camera mark the footage, how fast typing plays, and an
 * end card.
 */
import type { Canvas, TextStyle } from "#formats/composition";
import type { Pass, Preset } from "#contracts/plugins";
import type { CaptionLook } from "#presets/plain";
import type { MarkOptions } from "#presets/marks";
import type { OutroOptions } from "#passes/outro";
import { backdrop } from "#passes/backdrop";
import { cut } from "#passes/cut";
import { marks } from "#presets/marks";
import { narrate } from "#passes/narrate";
import { outro } from "#passes/outro";
import { stage } from "#passes/stage";
import { voice } from "#passes/voice";

/** How a phone film looks. */
interface PhoneStageOptions extends MarkOptions {
  /** Paints the canvas: one colour, or two for a soft diagonal gradient. Left out, plain light grey. */
  background?: OutroOptions["background"];
  /** Changes to the caption's `font`, `size`, `color` or `background`; the title takes the same font and colour. */
  caption?: CaptionLook;
  /** Draws a phone around the screen: a bezel, side buttons and a soft shadow. Default true. */
  device?: boolean;
  /** An end card after the film: the brand's logo with `lines` under it, on the stage's background. */
  outro?: Omit<OutroOptions, "background">;
  /** The words beside the phone; default the scenario's title, else the timeline's goal. */
  title?: string;
  /** How much faster long typing plays; default the cut's 2. A phone types slowly, a field at a time. */
  typingRate?: number;
}

/*
 * The column beside the phone, its block centred on the phone's middle: the logo (the stage
 * puts it above the title), the title, then the captions, all lined up on the left.
 */
const COLUMN = { left: 800, width: 920 },
  CAPTION: TextStyle = { align: "left", box: { height: 340, left: COLUMN.left, top: 500, width: COLUMN.width }, color: "#3A3A3A", font: "Inter", size: 48 },
  /*
   * The phone, 960 tall, with room on its left; its width is an iPhone's shape (402×874
   * points), so a phone recording fills it exactly.
   */
  FRAME = { height: 960, left: 240, top: 60, width: 442 },
  PLAIN_GREY = "#F4F4F2",
  CANVAS: Canvas = { background: PLAIN_GREY, fps: 30, height: 1080, width: 1920 },
  TITLE: TextStyle = { align: "left", box: { height: 140, left: COLUMN.left, top: 330, width: COLUMN.width }, color: "#141414", font: "Inter", size: 44 },
  /**
   * The caption and title styles with a look's changes: the title takes the caption's font,
   * and its colour too when the caption stands on the canvas without a box.
   * @param {CaptionLook} [look] - The changes; none by default.
   * @returns {Record<string, TextStyle>} The "caption" and "title" styles.
   */
  stylesFor = (look: CaptionLook = {}): Record<string, TextStyle> => {
    const { background, ...rest } = look,
      caption: TextStyle = { ...CAPTION, ...rest, ...(typeof background === "string" && { background }) },
      title: TextStyle = { ...TITLE, font: caption.font, ...(typeof background !== "string" && typeof look.color === "string" && { color: look.color }) };
    return { caption, title };
  },
  /**
   * How taps show on a phone: the marks without the desktop pointer. A finger has no arrow
   * that glides between taps; a tap shows where it lands (a ripple) and nothing else.
   * @param {MarkOptions} options - The marks asked for.
   * @returns {Pass[]} The passes.
   */
  touches = (options: MarkOptions): Pass[] => marks(options).filter((pass) => pass.name !== "cursor"),
  /**
   * The phone stage preset.
   * @param {PhoneStageOptions} [options] - The title, the backdrop, the caption's look, the marks and the end card.
   * @returns {Preset} The preset.
   */
  phoneStage = (options: PhoneStageOptions = {}): Preset => {
    const { background = null, caption, device = true, outro: card, title, typingRate, ...marked } = options,
      after: Pass[] = [],
      canvas = CANVAS,
      styles = stylesFor(caption);
    if (background !== null || device) {
      after.push(backdrop(background ?? PLAIN_GREY, { device }));
    }
    if (card) {
      // The card's lines in the title's type, centred, as large as a caption.
      styles.outro = { align: "center", color: styles.title?.color ?? TITLE.color, font: styles.caption?.font ?? CAPTION.font, size: styles.caption?.size ?? CAPTION.size };
      after.push(outro({ ...card, ...(background !== null && { background }) }));
    }
    return {
      name: "phoneStage",
      passes: [narrate(), voice(), cut({ canvas, frame: FRAME, styles, ...(typeof typingRate === "number" && { typingRate }) }), ...touches(marked), stage({ ...(typeof title === "string" && { title }) }), ...after],
    };
  };

export { phoneStage };
export type { PhoneStageOptions };
