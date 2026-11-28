/**
 * A phone drawn around its screen: a near-black bezel following the screen's rounded corners,
 * a titanium rail around it with a lighter edge catching the light, slim side buttons (the
 * action button and volume on the left, the side button on the right) and a soft shadow on
 * the background. It is painted into the backdrop, under the footage, so the screen is the
 * real recording, status bar and all, and taps and ripples land where they did. Sizes are
 * written in pixels on a 1080-high canvas and scale with the canvas.
 */
import type { Point, Rect, Size } from "#formats/timeline";
import { backgroundAt, endsOf, layered, scaled } from "#passes/window-chrome";
import { coverage, distanceTo, mix, paint } from "#core/paint";
import type { Background } from "#passes/window-chrome";
import type { Canvas } from "#formats/composition";
import type { Rgba } from "#core/colour";
import type { RoundedBox } from "#core/paint";
import { encodePng } from "#core/png";
import { parseColour } from "#core/colour";

/** Where each part of the phone is on the canvas. */
interface Device {
  /** The phone's outline: the screen and its bezel. */
  body: RoundedBox;
  /** The side buttons, each a slim rounded bar half under the body. */
  buttons: RoundedBox[];
  /** The black glass inside the rail, around the screen. */
  glass: RoundedBox;
}

/** Where a side button sits: its side, and its top and length as shares of the body's height. */
interface SideButton {
  from: number;
  length: number;
  side: "left" | "right";
}

/** The bezel around the screen, the rail (the metal band) its outer part, and the bright edge on the rail. */
const BEZEL = 16,
  /** How far a button stands out from the body, and how thick it is (half of it under the body). */
  BUTTON = { depth: 3, radius: 2, thickness: 8 },
  EDGE = 1.5,
  FALLOFF = 2.4,
  NONE = 0,
  ONE = 1,
  RAIL = 3,
  /** Past this many shadow blurs from the body a pixel is background alone. */
  REACH = 3,
  SCREEN_CORNER_SHARE = 0.12,
  /** The shadow is the background's darker end, darkened: coloured like a real shadow, never grey on a colour. */
  SHADE = { colour: { alpha: 255, blue: 0, green: 0, red: 0 }, share: 0.72 },
  /** Two shadows, as the window casts: a wide soft one that lifts the phone, and a tight one that grounds its edge. */
  SHADOWS = [
    { alpha: 0.3, blur: 44, drop: 20 },
    { alpha: 0.18, blur: 3, drop: 1 },
  ],
  /* Placed like an iPhone 17 Pro's: the action button and two volume buttons on the left, the side button on the right. */
  SIDE_BUTTONS: SideButton[] = [
    { from: 0.185, length: 0.055, side: "left" },
    { from: 0.275, length: 0.1, side: "left" },
    { from: 0.4, length: 0.1, side: "left" },
    { from: 0.3, length: 0.15, side: "right" },
  ],
  WIDEST_SHADOW = Math.max(...SHADOWS.map((shadow) => shadow.blur + shadow.drop)),
  /* Read once: a frame paints a million pixels. */
  COLOURS = { button: parseColour("#38383C"), edge: parseColour("#A4A4AA99"), glass: parseColour("#060607"), rail: parseColour("#2A2A2D") },
  /**
   * A side button's bar beside a body.
   * @param {Rect} body - The body's rect.
   * @param {SideButton} button - Where on the body it sits.
   * @param {Canvas} canvas - The canvas, which sizes it.
   * @returns {RoundedBox} The button.
   */
  buttonOf = (body: Rect, button: SideButton, canvas: Canvas): RoundedBox => {
    const thickness = scaled(canvas, BUTTON.thickness),
      out = scaled(canvas, BUTTON.depth);
    let left = body.left + body.width + out - thickness;
    if (button.side === "left") {
      left = body.left - out;
    }
    return { corners: "all", radius: scaled(canvas, BUTTON.radius), rect: { height: Math.round(body.height * button.length), left, top: body.top + Math.round(body.height * button.from), width: thickness } };
  },
  /**
   * A rect grown by the same amount on every side.
   * @param {Rect} rect - The rect.
   * @param {number} by - How far, in pixels; negative shrinks it.
   * @returns {Rect} The grown rect.
   */
  grown = (rect: Rect, by: number): Rect => ({ height: rect.height + by + by, left: rect.left - by, top: rect.top - by, width: rect.width + by + by }),
  /**
   * Whether a point is in a rect.
   * @param {Rect} rect - The rect.
   * @param {Point} point - Where.
   * @returns {boolean} True inside.
   */
  inside = (rect: Rect, point: Point): boolean => point.left >= rect.left && point.left <= rect.left + rect.width && point.top >= rect.top && point.top <= rect.top + rect.height,
  /**
   * How far from the phone its shadows or its body can reach.
   * @param {Device} device - The phone.
   * @param {Canvas} canvas - The canvas.
   * @returns {Rect} The rect outside which a pixel is background alone.
   */
  reachOf = (device: Device, canvas: Canvas): Rect => grown(device.body.rect, scaled(canvas, REACH * WIDEST_SHADOW)),
  /**
   * The corner radius of a phone's screen, from its size on the canvas.
   * @param {Size} size - The screen's size.
   * @returns {number} The radius, in pixels.
   */
  screenRadius = (size: Size): number => Math.round(Math.min(size.width, size.height) * SCREEN_CORNER_SHARE),
  /**
   * Where the phone's parts go around its screen.
   * @param {Rect} screen - The screen's rect: the footage's.
   * @param {Canvas} canvas - The canvas.
   * @returns {Device} The body, its glass and its buttons.
   */
  deviceOf = (screen: Rect, canvas: Canvas): Device => {
    const bezel = scaled(canvas, BEZEL),
      rail = scaled(canvas, RAIL),
      corner = screenRadius(screen),
      body = grown(screen, bezel);
    if (body.left < NONE || body.top < NONE || body.left + body.width > canvas.width || body.top + body.height > canvas.height) {
      throw new Error("The phone's frame needs room around the screen on the canvas: give the footage a margin, or leave the frame out with phoneStage({ device: false }).");
    }
    return {
      body: { corners: "all", radius: corner + bezel, rect: body },
      buttons: SIDE_BUTTONS.map((button) => buttonOf(body, button, canvas)),
      glass: { corners: "all", radius: corner + bezel - rail, rect: grown(screen, bezel - rail) },
    };
  },
  /**
   * How dark the phone's shadows make a point.
   * @param {RoundedBox} body - The phone's outline.
   * @param {Canvas} canvas - The canvas, which sizes the shadows.
   * @param {Point} point - Where.
   * @returns {number[]} Each shadow's alpha there, 0 to 1.
   */
  shadowsAt = (body: RoundedBox, canvas: Canvas, point: Point): number[] =>
    SHADOWS.map((shadow) => {
      const dropped: RoundedBox = { ...body, rect: { ...body.rect, top: body.rect.top + scaled(canvas, shadow.drop) } },
        away = Math.max(NONE, distanceTo(dropped, point.left, point.top)) / Math.max(ONE, scaled(canvas, shadow.blur));
      return shadow.alpha * Math.exp(-FALLOFF * away * away);
    }),
  /**
   * The phone at a point, over the background: its shadows, the buttons, the rail, its bright edge and the glass.
   * @param {Device} device - The phone.
   * @param {Canvas} canvas - The canvas.
   * @param {{ point: Point; shadow: Rgba; under: Rgba }} spot - Where, the shadows' colour, and the background there.
   * @returns {Rgba} The colour.
   */
  deviceAt = (device: Device, canvas: Canvas, spot: { point: Point; shadow: Rgba; under: Rgba }): Rgba => {
    const { left, top } = spot.point,
      outline = distanceTo(device.body, left, top),
      edge = scaled(canvas, EDGE),
      layers = [
        ...shadowsAt(device.body, canvas, spot.point).map((amount) => ({ amount, colour: spot.shadow })),
        ...device.buttons.map((button) => ({ amount: coverage(distanceTo(button, left, top)), colour: COLOURS.button })),
        { amount: coverage(outline), colour: COLOURS.rail },
        // A thin ring just inside the outline: the metal's edge catching the light.
        { amount: coverage(outline) - coverage(outline + edge), colour: COLOURS.edge },
        { amount: coverage(distanceTo(device.glass, left, top)), colour: COLOURS.glass },
      ];
    return layered(spot.under, layers);
  },
  /**
   * The backdrop with a phone around the screen: the background, the phone's shadows and the phone.
   * @param {Canvas} canvas - The canvas.
   * @param {Rect} screen - The screen's rect: the footage's.
   * @param {Background} background - One colour, or two for a soft diagonal gradient from top left.
   * @returns {Promise<Uint8Array>} The PNG, the canvas's size.
   */
  drawPhone = async (canvas: Canvas, screen: Rect, background: Background): Promise<Uint8Array> => {
    const device = deviceOf(screen, canvas),
      ends = endsOf(background),
      shadow = mix(ends[ONE], SHADE.colour, SHADE.share),
      reach = reachOf(device, canvas),
      pixels = paint(canvas, (left, top) => {
        const point = { left, top },
          plain = backgroundAt(canvas, ends, point);
        if (!inside(reach, point)) {
          return plain;
        }
        return deviceAt(device, canvas, { point, shadow, under: plain });
      }),
      png = await encodePng({ format: "rgba", height: canvas.height, pixels, width: canvas.width });
    return png;
  };

export { deviceOf, drawPhone, screenRadius };
export type { Device };
