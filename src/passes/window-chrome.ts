/**
 * How a browser window is drawn around footage: where its title bar, buttons and address
 * pill go, and the backdrop under it all (the background, the window's shadows and the bar)
 * as pixels. Sizes are written in pixels on a 1080-high canvas and scale with the canvas.
 */
import type { Point, Rect, Size } from "#formats/timeline";
import { coverage, distanceTo, mix, over, paint, roundedMask } from "#core/paint";
import type { Canvas } from "#formats/composition";
import type { Rgba } from "#core/colour";
import type { RoundedBox } from "#core/paint";
import { encodePng } from "#core/png";
import { parseColour } from "#core/colour";

/** Where each part of the window is on the canvas. */
interface Chrome {
  bar: Rect;
  /** The three buttons' middles, left to right. */
  buttons: Point[];
  pill: Rect;
  window: Rect;
}

/** The canvas around the window: one colour, or two for a soft diagonal gradient from top left. */
type Background = string | readonly [string, string];

const BAR = 46,
  BUTTON = { first: 22, pitch: 20, radius: 6 },
  COLOURS = {
    background: ["#ECEEF2", "#D9DDE4"] as const,
    bar: "#F6F6F6",
    buttons: ["#FF5F57", "#FEBC2E", "#28C840"],
    hairline: "#DADADA",
    pill: "#E9E9E9",
  },
  CORNER = 12,
  /** How quickly a shadow fades with distance, in blurs. */
  FALLOFF = 2.4,
  HALF = 2,
  /** The header above the window, for the brand's logo and the film's title, and the gap under it. */
  HEADER = { gap: 22, height: 60 },
  MARGIN = { bottom: 26, side: 48, top: 40 },
  NONE = 0,
  ONE = 1,
  PILL = { height: 28, radius: 8, share: 0.46 },
  REFERENCE_HEIGHT = 1080,
  /** The shadow is the background's darker end, darkened: coloured like a real shadow, never grey on a colour. */
  SHADE = { colour: { alpha: 255, blue: 0, green: 0, red: 0 }, share: 0.72 },
  /** Two shadows: a wide soft one that lifts the window, and a tight one that grounds its edge. */
  SHADOWS = [
    { alpha: 0.26, blur: 46, drop: 18 },
    { alpha: 0.16, blur: 3, drop: 1 },
  ],
  /**
   * The canvas's colour at a point: the one colour, or the gradient's from top left to bottom right.
   * @param {Size} size - The canvas.
   * @param {readonly [Rgba, Rgba]} ends - The gradient's two ends (the same colour twice for none).
   * @param {Point} point - Where.
   * @returns {Rgba} The colour.
   */
  backgroundAt = (size: Size, ends: readonly [Rgba, Rgba], point: Point): Rgba => mix(ends[NONE], ends[ONE], (point.left / size.width + point.top / size.height) / HALF),
  /**
   * The background's two ends: a colour twice, or a gradient's two.
   * @param {Background | undefined} background - The option; left out, a light grey gradient.
   * @returns {readonly [Rgba, Rgba]} The ends.
   */
  endsOf = (background: Background | undefined): readonly [Rgba, Rgba] => {
    if (typeof background === "string") {
      return [parseColour(background), parseColour(background)];
    }
    const [from, to] = background ?? COLOURS.background;
    return [parseColour(from), parseColour(to)];
  },
  /**
   * The background alone, the canvas's size: what an end card is drawn on.
   * @param {Canvas} canvas - The canvas.
   * @param {Background | undefined} background - The background; left out, the light grey gradient.
   * @returns {Promise<Uint8Array>} The PNG.
   */
  drawBackground = async (canvas: Canvas, background: Background | undefined): Promise<Uint8Array> => {
    const ends = endsOf(background),
      png = await encodePng({ format: "rgba", height: canvas.height, pixels: paint(canvas, (left, top) => backgroundAt(canvas, ends, { left, top })), width: canvas.width });
    return png;
  },
  /**
   * Whether a point is in the title bar's rect, where it is worth drawing.
   * @param {Rect} bar - The bar.
   * @param {Point} point - Where.
   * @returns {boolean} True inside.
   */
  inBar = (bar: Rect, point: Point): boolean => point.left >= bar.left - ONE && point.left <= bar.left + bar.width + ONE && point.top >= bar.top - ONE && point.top <= bar.top + bar.height + ONE,
  /**
   * Colours laid one over another, bottom first.
   * @param {Rgba} under - The colour at the bottom.
   * @param {{ amount: number; colour: Rgba }[]} layers - Each colour, and how much of the pixel it covers.
   * @returns {Rgba} The result.
   */
  layered = (under: Rgba, layers: readonly { amount: number; colour: Rgba }[]): Rgba => {
    let colour = under;
    for (const layer of layers) {
      colour = over(colour, layer.colour, layer.amount);
    }
    return colour;
  },
  /**
   * Pixels on a canvas, from pixels on a 1080-high one.
   * @param {Canvas} canvas - The canvas.
   * @param {number} pixels - At 1080 high.
   * @returns {number} On this canvas, rounded.
   */
  scaled = (canvas: Canvas, pixels: number): number => Math.round((pixels * canvas.height) / REFERENCE_HEIGHT),
  /**
   * The title bar at a point, over what is under it: the bar, its hairline, the buttons and the address pill.
   * @param {Chrome} chrome - The window.
   * @param {Canvas} canvas - The canvas.
   * @param {{ point: Point; under: Rgba }} spot - Where, and the colour under the bar there.
   * @returns {Rgba} The colour.
   */
  barAt = (chrome: Chrome, canvas: Canvas, spot: { point: Point; under: Rgba }): Rgba => {
    const { left, top } = spot.point,
      bar: RoundedBox = { corners: "top", radius: scaled(canvas, CORNER), rect: chrome.bar },
      hairline: RoundedBox = { corners: "all", radius: NONE, rect: { ...chrome.bar, height: ONE, top: chrome.bar.top + chrome.bar.height - ONE } },
      pill: RoundedBox = { corners: "all", radius: scaled(canvas, PILL.radius), rect: chrome.pill },
      radius = scaled(canvas, BUTTON.radius),
      layers = [
        { amount: coverage(distanceTo(bar, left, top)), colour: COLOURS.bar },
        { amount: coverage(distanceTo(hairline, left, top)), colour: COLOURS.hairline },
        ...chrome.buttons.map((middle, index) => ({ amount: coverage(Math.hypot(left - middle.left, top - middle.top) - radius), colour: COLOURS.buttons[index] ?? COLOURS.bar })),
        { amount: coverage(distanceTo(pill, left, top)), colour: COLOURS.pill },
      ];
    return layered(spot.under, layers.map((layer) => ({ amount: layer.amount, colour: parseColour(layer.colour) })));
  },
  /**
   * Where the window's parts go around the footage.
   * @param {Rect} footage - The footage's rect.
   * @param {Canvas} canvas - The canvas.
   * @returns {Chrome} The window, its bar, buttons and address pill.
   */
  chromeOf = (footage: Rect, canvas: Canvas): Chrome => {
    const bar = { height: scaled(canvas, BAR), left: footage.left, top: footage.top - scaled(canvas, BAR), width: footage.width },
      middle = bar.top + bar.height / HALF,
      pillHeight = scaled(canvas, PILL.height),
      pillWidth = Math.round(footage.width * PILL.share);
    if (bar.top < NONE) {
      throw new Error("The browser window needs room above the footage for its title bar: use plain({ window }), or fit the footage with windowFrame.");
    }
    return {
      bar,
      buttons: [NONE, ONE, ONE + ONE].map((index) => ({ left: bar.left + scaled(canvas, BUTTON.first + index * BUTTON.pitch), top: middle })),
      pill: { height: pillHeight, left: bar.left + Math.round((bar.width - pillWidth) / HALF), top: Math.round(middle - pillHeight / HALF), width: pillWidth },
      window: { ...footage, height: footage.height + bar.height, top: bar.top },
    };
  },
  /**
   * The header above a window: as wide as the window, just above its title bar.
   * @param {Chrome} chrome - The window.
   * @param {Canvas} canvas - The canvas.
   * @returns {Rect} The header's rect.
   */
  headerOf = (chrome: Chrome, canvas: Canvas): Rect => {
    const height = scaled(canvas, HEADER.height),
      top = chrome.window.top - scaled(canvas, HEADER.gap) - height;
    if (top < NONE) {
      throw new Error("The browser window's header needs room above the window: use plain({ window }), or fit the footage with windowFrame(area, canvas, true).");
    }
    return { height, left: chrome.window.left, top, width: chrome.window.width };
  },
  /**
   * How dark the window's shadows make a point: each fades from its full alpha at the window's
   * edge, dropped below it, to nothing a few blurs away.
   * @param {Chrome} chrome - The window.
   * @param {Canvas} canvas - The canvas, which sizes the shadows.
   * @param {Point} point - Where.
   * @returns {number[]} Each shadow's alpha there, 0 to 1.
   */
  shadowsAt = (chrome: Chrome, canvas: Canvas, point: Point): number[] =>
    SHADOWS.map((shadow) => {
      const box: RoundedBox = { corners: "all", radius: scaled(canvas, CORNER), rect: { ...chrome.window, top: chrome.window.top + scaled(canvas, shadow.drop) } },
        away = Math.max(NONE, distanceTo(box, point.left, point.top)) / Math.max(ONE, scaled(canvas, shadow.blur));
      return shadow.alpha * Math.exp(-FALLOFF * away * away);
    }),
  /**
   * The backdrop's pixels: the background, the window's shadows and its title bar.
   * @param {Chrome} chrome - The window.
   * @param {Canvas} canvas - The canvas.
   * @param {readonly [Rgba, Rgba]} ends - The background's colours.
   * @returns {Uint8Array} The pixels, red, green, blue and alpha.
   */
  backdropPixels = (chrome: Chrome, canvas: Canvas, ends: readonly [Rgba, Rgba]): Uint8Array => {
    const shadow = mix(ends[ONE], SHADE.colour, SHADE.share);
    return paint(canvas, (left, top) => {
      const point = { left, top },
        lit = layered(
          backgroundAt(canvas, ends, point),
          shadowsAt(chrome, canvas, point).map((amount) => ({ amount, colour: shadow })),
        );
      if (!inBar(chrome.bar, point)) {
        return lit;
      }
      return barAt(chrome, canvas, { point, under: lit });
    });
  },
  /**
   * The window's two pictures: the backdrop (the canvas's size) and the footage's mask, with
   * its bottom corners rounded to meet the window's.
   * @param {Chrome} chrome - The window.
   * @param {Canvas} canvas - The canvas.
   * @param {Background | undefined} background - The background.
   * @returns {Promise<{ backdrop: Uint8Array; mask: Uint8Array }>} Both PNGs.
   */
  drawWindow = async (chrome: Chrome, canvas: Canvas, background: Background | undefined): Promise<{ backdrop: Uint8Array; mask: Uint8Array }> => {
    const footage = { height: chrome.window.height - chrome.bar.height, width: chrome.window.width },
      around = backdropPixels(chrome, canvas, endsOf(background)),
      corners = roundedMask(footage, { corners: "bottom", radius: scaled(canvas, CORNER) }),
      [backdrop, mask] = await Promise.all([encodePng({ format: "rgba", height: canvas.height, pixels: around, width: canvas.width }), encodePng({ format: "grey", ...footage, pixels: corners })]);
    return { backdrop, mask };
  },
  /**
   * Where a preset fits the footage so a window's frame fits around it: inside the space given,
   * with a margin on every side and the title bar's height kept free above it, and a header's
   * above that when the window has one.
   * @param {Rect} area - The space the window may use, in canvas pixels.
   * @param {Canvas} canvas - The canvas.
   * @param {boolean} [header] - Whether to keep room for a header; default not.
   * @returns {Rect} The box to fit the footage into (the cut's `frame`).
   */
  windowFrame = (area: Rect, canvas: Canvas, header = false): Rect => {
    const side = scaled(canvas, MARGIN.side);
    let top = scaled(canvas, MARGIN.top) + scaled(canvas, BAR);
    if (header) {
      top += scaled(canvas, HEADER.height) + scaled(canvas, HEADER.gap);
    }
    return { height: area.height - top - scaled(canvas, MARGIN.bottom), left: area.left + side, top: area.top + top, width: area.width - side - side };
  };

export { backgroundAt, chromeOf, drawBackground, drawWindow, endsOf, headerOf, layered, scaled, windowFrame };
export type { Background, Chrome };
