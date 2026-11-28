/**
 * The outro pass: an end card after the film. The last frame holds while a card on the
 * background fades in over it (so the window fades out), then the brand's logo, large and
 * centred, fades in with a line or two under it, and the card holds. The logo waits for the
 * window to be gone: crossed with the app, it reads as a muddle. Nothing is said over it and no
 * caption is added, so the film's sound simply ends and the .vtt and guide are unchanged.
 *
 * What ran to the film's end (the header, the address, the camera) runs on under the fade
 * rather than cutting out, and text fades with it, since text is drawn over images.
 */
import type { Canvas, Clip, Composition, Overlay, TextStyle } from "#formats/composition";
import type { Pass, PassContext } from "#contracts/plugins";
import { brandLogo, logoRect } from "#passes/logo";
import { drawBackground, scaled } from "#passes/window-chrome";
import type { Background } from "#passes/window-chrome";
import type { Ms } from "#formats/timeline";
import { film } from "#passes/look";
import { hashBytes } from "#core/hash";

/** How the end card looks. */
interface OutroOptions {
  /** The card's background: one colour, or two for a soft diagonal gradient from top left. Default the window's light grey gradient. */
  background?: Background;
  /** The words under the logo, a line each, in the "outro" style. */
  lines?: readonly string[];
  /** How long the card shows, its fade included; default 3000. */
  ms?: Ms;
}

/** At 1080 high: the logo's height, the room between it and the lines, the lines' size, and the margin they wrap inside. */
const CARD = { gap: 56, logo: 112, margin: 160, size: 52 },
  DEFAULT_MS = 3000,
  /** The card fades in over this long, then the logo and lines over `SETTLE`. */
  FADE = 600,
  HALF = 2,
  HASH_LENGTH = 16,
  LAST = -1,
  LINE = 1.2,
  SETTLE = 400,
  START = 0,
  STYLE = "outro",
  VERSION = 1,
  /**
   * How the card's block of logo and lines is laid out: the logo's height, the gap under it
   * and the block's top, centring it on the canvas.
   * @param {Canvas} canvas - The canvas.
   * @param {{ hasLogo: boolean; line: number; lines: number }} block - Whether there is a logo, a line's height and how many lines.
   * @returns {{ gap: number; logoHeight: number; top: number }} The layout.
   */
  blockOf = (canvas: Canvas, block: { hasLogo: boolean; line: number; lines: number }): { gap: number; logoHeight: number; top: number } => {
    let gap = START,
      logoHeight = START;
    if (block.hasLogo) {
      logoHeight = scaled(canvas, CARD.logo);
    }
    if (block.hasLogo && block.lines > START) {
      gap = scaled(canvas, CARD.gap);
    }
    return { gap, logoHeight, top: Math.round((canvas.height - logoHeight - gap - block.line * block.lines) / HALF) };
  },
  /**
   * The card's overlays: the background, the logo and the lines, the block centred on the canvas.
   * @param {PassContext} context - The build's context: the brand and the store.
   * @param {{ composition: Composition; options: OutroOptions; style: TextStyle }} card - The film, the outro's options and the lines' style.
   * @returns {Promise<Overlay[]>} The overlays, bottom first.
   */
  cardOverlays = async (context: PassContext, card: { composition: Composition; options: OutroOptions; style: TextStyle }): Promise<Overlay[]> => {
    const { canvas, duration: at } = card.composition,
      duration = card.options.ms ?? DEFAULT_MS,
      fade = { in: Math.min(FADE, duration) },
      shown = { at: at + fade.in, duration: duration - fade.in, fade: { in: Math.min(SETTLE, duration - fade.in) } },
      png = await drawBackground(canvas, card.options.background),
      background = await context.store.put(`outro/card-${hashBytes(png).slice(START, HASH_LENGTH)}.png`, png),
      logo = await brandLogo(context),
      lines = card.options.lines ?? [],
      line = Math.round(card.style.size * LINE),
      { gap, logoHeight, top } = blockOf(canvas, { hasLogo: logo !== null, line, lines: lines.length }),
      margin = scaled(canvas, CARD.margin),
      overlays: Overlay[] = [{ asset: background, at, duration, fade, kind: "image", rect: { height: canvas.height, left: START, top: START, width: canvas.width } }];
    if (logo) {
      const rect = logoRect(logo.size, { height: logoHeight, left: START, top });
      overlays.push({ ...shown, asset: logo.asset, kind: "image", rect: { ...rect, left: Math.round((canvas.width - rect.width) / HALF) } });
    } else {
      context.log(`outro: ${context.brand.name} has no logo, so the end card shows the lines alone.`);
    }
    for (const [index, text] of lines.entries()) {
      overlays.push({ ...shown, kind: "text", rect: { height: line, left: margin, top: top + logoHeight + gap + line * index, width: canvas.width - margin - margin }, style: STYLE, text });
    }
    return overlays;
  },
  /**
   * The last moment of footage the film shows, which the card holds under it.
   * @param {Clip[]} video - The film's clips.
   * @returns {Ms} On the footage's clock.
   */
  lastFrame = (video: readonly Clip[]): Ms => {
    const last = video.at(LAST);
    if (!last) {
      return START;
    }
    if ("hold" in last) {
      return last.hold;
    }
    return last.to;
  },
  /**
   * The lines' style: the composition's "outro" style, else dark Inter, centred.
   * @param {Readonly<Record<string, TextStyle>>} styles - The composition's styles.
   * @param {Canvas} canvas - The canvas.
   * @returns {TextStyle} The style.
   */
  outroStyle = (styles: Readonly<Record<string, TextStyle>>, canvas: Canvas): TextStyle => styles[STYLE] ?? { align: "center", color: "#141414", font: "Inter", size: scaled(canvas, CARD.size) },
  /**
   * The overlays that ran to the film's end run on through the card's fade; text fades out with it.
   * @param {Overlay[]} overlays - The film's overlays.
   * @param {Ms} end - The film's end, before the card.
   * @returns {Overlay[]} The overlays.
   */
  runOn = (overlays: readonly Overlay[], end: Ms): Overlay[] =>
    overlays.map((overlay) => {
      if (overlay.at + overlay.duration < end) {
        return overlay;
      }
      if (overlay.kind === "text") {
        return { ...overlay, duration: overlay.duration + FADE, fade: { ...overlay.fade, out: FADE } };
      }
      return { ...overlay, duration: overlay.duration + FADE };
    }),
  /**
   * The outro pass: holds the last frame and lays the end card over it.
   * @param {OutroOptions} [options] - The background, the lines and how long it shows.
   * @returns {Pass} The pass.
   */
  outro = (options: OutroOptions = {}): Pass => ({
    name: "outro",
    run: async (build, context) => {
      const { composition } = film(build),
        { duration } = composition,
        ms = options.ms ?? DEFAULT_MS,
        style = outroStyle(composition.styles, composition.canvas),
        card = await cardOverlays(context, { composition, options, style });
      return {
        ...build,
        composition: {
          ...composition,
          duration: duration + ms,
          overlays: [...runOn(composition.overlays, duration), ...card],
          styles: { ...composition.styles, [STYLE]: style },
          video: [...composition.video, { at: duration, duration: ms, hold: lastFrame(composition.video) }],
        },
      };
    },
    settings: options,
    uses: ["brand.logo"],
    version: VERSION,
  });

export { outro };
export type { OutroOptions };
