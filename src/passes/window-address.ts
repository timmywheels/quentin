/**
 * The address a browser window shows: the host and path of the page on screen, never a
 * query, changing as the page does. It is text over the window's address pill, shortened
 * in the middle when it is longer than the pill.
 */
import type { ActionEvent, Timeline } from "#formats/timeline";
import type { Canvas, Overlay, TextStyle } from "#formats/composition";
import type { Chrome } from "#passes/window-chrome";
import { scaled } from "#passes/window-chrome";
import { shownActions } from "#formats/events";

/** One address shown from a moment on the film. */
interface Address {
  at: number;
  text: string;
}

/** Where the addresses go, and for how long the film runs. */
interface Placing {
  canvas: Canvas;
  chrome: Chrome;
  duration: number;
}

/** A typical UI font's character is about this many ems wide: an address longer than its pill is shortened. */
const CHARACTER = 0.56,
  ELLIPSIS = "\u2026",
  HALF = 2,
  /** A typical UI font's line is 1.2 ems: the address is centred on its pill by it. */
  LINE = 1.2,
  NONE = 0,
  ONE = 1,
  PREVIOUS = 1,
  STYLE = "address",
  TEXT = { colour: "#4A4A4A", font: "Inter", inset: 14, size: 15 },
  /**
   * An address as the bar shows it: the host and the path, never a query; a page on another
   * site already carries its own host.
   * @param {string} host - The host the film shows.
   * @param {string} where - The screen's path, from the timeline.
   * @returns {string} The address.
   */
  addressOf = (host: string, where: string): string => {
    if (where.startsWith("/")) {
      return `${host}${where}`.split("?")[NONE] ?? host;
    }
    return where.split("?")[NONE] ?? where;
  },
  /**
   * The address style, unless the composition has one: small grey type in the pill, in a UI font.
   * @param {Canvas} canvas - The canvas.
   * @returns {TextStyle} The style.
   */
  addressStyle = (canvas: Canvas): TextStyle => ({ color: TEXT.colour, font: TEXT.font, size: scaled(canvas, TEXT.size) }),
  /**
   * An address shortened to fit its pill, keeping its start (the host) and its end (the page).
   * @param {string} text - The address.
   * @param {number} room - How many characters fit.
   * @returns {string} The address, or a shortened one.
   */
  fitted = (text: string, room: number): string => {
    if (text.length <= room) {
      return text;
    }
    const head = Math.ceil((room - ONE) / HALF);
    return `${text.slice(NONE, head)}${ELLIPSIS}${text.slice(text.length - (room - ONE - head))}`;
  },
  /**
   * The address overlays: each address in the pill from its moment to the next one's.
   * @param {Address[]} list - The addresses.
   * @param {Placing} placing - The window, the canvas and the film's length.
   * @param {TextStyle} style - The address style.
   * @returns {Overlay[]} The text overlays.
   */
  addressOverlays = (list: readonly Address[], placing: Placing, style: TextStyle): Overlay[] => {
    const inset = scaled(placing.canvas, TEXT.inset),
      height = Math.round(style.size * LINE),
      rect = { height, left: placing.chrome.pill.left + inset, top: Math.round(placing.chrome.pill.top + (placing.chrome.pill.height - height) / HALF), width: placing.chrome.pill.width - inset - inset },
      room = Math.floor(rect.width / (style.size * CHARACTER));
    return list.map((address, index) => ({ at: address.at, duration: (list[index + ONE]?.at ?? placing.duration) - address.at, kind: "text", rect, style: STYLE, text: fitted(address.text, room) }));
  },
  /**
   * When the film shows the action ahead of another settled: where a page it went to is shown from.
   * @param {ActionEvent | undefined} before - The action ahead, if any.
   * @param {(source: number) => number} time - When the film first shows a moment of the footage, or later footage.
   * @returns {number} The moment; the film's start when nothing is ahead.
   */
  settled = (before: ActionEvent | undefined, time: (source: number) => number): number => {
    if (!before) {
      return NONE;
    }
    return time(before.end);
  },
  /**
   * The addresses a film shows: the first action's page from the start, then each new page
   * from when the action that went there settled.
   * @param {Timeline} timeline - The timeline, for its screens and first page.
   * @param {(source: number) => number} time - When the film first shows a moment of the footage, or later footage.
   * @param {string | undefined} host - The host to show, in place of the recorded one.
   * @returns {Address[]} The addresses, in time order.
   */
  addresses = (timeline: Timeline, time: (source: number) => number, host: string | undefined): Address[] => {
    const opened = timeline.events.find((event) => event.kind === "open"),
      url = new URL(opened?.url ?? "about:blank"),
      shown = host ?? url.host,
      actions = shownActions(timeline),
      list: Address[] = [{ at: NONE, text: addressOf(shown, url.pathname) }];
    for (const [index, action] of actions.entries()) {
      const text = addressOf(shown, timeline.screens[action.before]?.where ?? url.pathname);
      if (text !== list.at(-PREVIOUS)?.text) {
        list.push({ at: settled(actions[index - PREVIOUS], time), text });
      }
    }
    return list;
  };

export { STYLE, addressOverlays, addressStyle, addresses };
export type { Address, Placing };
