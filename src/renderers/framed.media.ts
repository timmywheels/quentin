/**
 * The framed film the ffmpeg media tests render: the test footage in a browser window on a
 * light blue backdrop, its bottom corners rounded, with one highlight on the time square that
 * fades in and out, and a red image beside the window that fades in as an end card does.
 * The window is drawn by the window pass's own drawing.
 */
import type { AssetRef, Rect } from "#formats/timeline";
import type { Canvas, Composition } from "#formats/composition";
import { chromeOf, drawWindow } from "#passes/window-chrome";
import type { Store } from "#contracts/plugins";

/** The window's two pictures, in the store. */
interface Framed {
  backdrop: AssetRef;
  mask: AssetRef;
}

const CANVAS: Canvas = { fps: 30, height: 1080, width: 1920 },
  /** On the backdrop left of the window: red fading in from 1s over 0.5s. */
  CARD: Rect = { height: 100, left: 40, top: 200, width: 100 },
  /* The footage 1:1, low enough on the canvas for the window's bar above it. */
  FOOTAGE: Rect = { height: 900, left: 240, top: 60, width: 1440 },
  /** Inside the time square (240, 60 to 340, 160), so its outline lies on one flat grey. */
  HIGHLIGHT: Rect = { height: 50, left: 265, top: 85, width: 50 },
  /**
   * Two seconds of the footage in its window, with a highlight from 0.5s to 1.5s and a red
   * image fading in from 1s.
   * @param {Composition} base - A composition to take the footage and timing from.
   * @param {Framed} window - The window's pictures.
   * @param {AssetRef} red - A red image.
   * @returns {Composition} The composition.
   */
  framedFilm = (base: Composition, window: Framed, red: AssetRef): Composition => ({
    ...base,
    audio: [],
    backdrop: window.backdrop,
    canvas: CANVAS,
    captions: [],
    chapters: [],
    cursor: [],
    duration: 2000,
    footage: { ...base.footage, mask: window.mask, rect: FOOTAGE },
    overlays: [
      { at: 500, duration: 1000, kind: "highlight", rect: HIGHLIGHT },
      { asset: red, at: 1000, duration: 1000, fade: { in: 500 }, kind: "image", rect: CARD },
    ],
    video: [{ at: 0, from: 0, to: 2000 }],
  }),
  /**
   * Draws the window around the footage and stores its backdrop and mask.
   * @param {Store} store - The store.
   * @returns {Promise<Framed>} Both, in the store.
   */
  storeWindow = async (store: Store): Promise<Framed> => {
    const drawn = await drawWindow(chromeOf(FOOTAGE, CANVAS), CANVAS, "#C7D2FE"),
      [backdrop, mask] = await Promise.all([store.put("window/backdrop.png", drawn.backdrop), store.put("window/mask.png", drawn.mask)]);
    return { backdrop, mask };
  };

export { CARD, HIGHLIGHT, framedFilm, storeWindow };
export type { Framed };
