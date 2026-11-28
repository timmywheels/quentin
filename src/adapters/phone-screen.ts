/**
 * Reads an iOS screen from the driver's view hierarchy: the controls a person could tap,
 * with roles from each element's kind, and the screen as text, one line per thing a person
 * would read, the way VoiceOver walks it. Pure: a hierarchy in, a screen out.
 */
import { APPLICATION, CELL, COVERS, NAVIGATION_BAR, SKIPPED, STATIC_TEXT, SWITCHES, flatten, nameOf, parseTree, roleOf } from "#adapters/phone-tree";
import type { Control, Point, Rect, Size } from "#formats/timeline";
import type { PhoneNode } from "#adapters/phone-node";
import { centre } from "#core/geometry";

/** A control as read, with what it holds now: typing has to clear a field's old text first. */
interface PhoneControl extends Control {
  value: string;
}

interface PhoneScreen {
  controls: PhoneControl[];
  /** The app's screen in points: what Maestro's coordinates are in. */
  points: Size;
  text: string;
  where: string;
}

/** What a walk finds: a control, or a line of text to read. */
interface Found {
  control: PhoneControl | null;
  line: string;
}

/** What every step of the walk needs to know about the screen. */
interface Walk {
  /** Bars and the keyboard: drawn over the content scrolled beneath them. */
  covers: PhoneNode[];
  /** Pixels per point: the footage's size over the screen's. */
  scale: number;
  screen: Rect;
}

const NOTHING = 0,
  /** How a switch's value reads: XCTest reports "1" and "0". */
  SWITCH_STATES: ReadonlyMap<string, string> = new Map([
    ["0", "off"],
    ["1", "on"],
  ]),
  /**
   * The box that answers a tap. A settings row's switch reports the whole row as itself,
   * but only the toggle at its end flips it, so a switch is tapped on its innermost switch.
   * @param {PhoneNode} node - A control.
   * @returns {Rect} Where to tap it, in points.
   */
  hitFrame = (node: PhoneNode): Rect => {
    if (!SWITCHES.has(node.kind)) {
      return node.frame;
    }
    return flatten(node).findLast((each) => each !== node && SWITCHES.has(each.kind))?.frame ?? node.frame;
  },
  /**
   * A box in the footage's pixels.
   * @param {Rect} frame - In points.
   * @param {number} scale - Pixels per point.
   * @returns {Rect} In pixels.
   */
  toPixels = (frame: Rect, scale: number): Rect => ({
    height: Math.round(frame.height * scale),
    left: Math.round(frame.left * scale),
    top: Math.round(frame.top * scale),
    width: Math.round(frame.width * scale),
  }),
  /**
   * Whether a point falls inside a box.
   * @param {Point} point - A point.
   * @param {Rect} box - A box.
   * @returns {boolean} True when inside.
   */
  within = (point: Point, box: Rect): boolean =>
    point.left >= box.left && point.left < box.left + box.width && point.top >= box.top && point.top < box.top + box.height,
  /**
   * Whether a person could see and tap an element: its middle is on the screen and not
   * under a bar or the keyboard (unless it is part of that bar).
   * @param {PhoneNode} node - An element.
   * @param {Walk} walk - The screen and what covers it.
   * @returns {boolean} True when it can be tapped.
   */
  visible = (node: PhoneNode, walk: Walk): boolean => {
    const middle = centre(node.frame);
    if (node.frame.width <= NOTHING || node.frame.height <= NOTHING || !within(middle, walk.screen)) {
      return false;
    }
    return !walk.covers.some((cover) => within(middle, cover.frame) && !flatten(cover).includes(node));
  },
  /**
   * What a control holds, as a person would read it: a switch's state, a field's text.
   * @param {PhoneNode} node - A control.
   * @returns {string} The value, or "" when there is none to show.
   */
  valueOf = (node: PhoneNode): string => {
    if (SWITCHES.has(node.kind)) {
      return SWITCH_STATES.get(node.value) ?? node.value;
    }
    // An empty field reports its placeholder as its value.
    if (node.value === node.placeholder) {
      return "";
    }
    return node.value;
  },
  /**
   * A control's line of text: its role, name and, when it says something new, its value.
   * @param {string} role - The role.
   * @param {string} name - The name.
   * @param {string} value - What it holds.
   * @returns {string} The line.
   */
  controlLine = (role: string, name: string, value: string): string => {
    const line = `- ${role} ${JSON.stringify(name)}`;
    // A row often folds its value into its label ("One-Handed Keyboard, Off"): say it once.
    if (value === "" || name === value || name.endsWith(`, ${value}`)) {
      return line;
    }
    return `${line}: ${value}`;
  },
  /**
   * The role an element plays here: a cell is a button only when nothing inside it is one,
   * since then the control inside is what a person taps.
   * @param {PhoneNode} node - An element.
   * @returns {string | null} Its role, or null.
   */
  roleHere = (node: PhoneNode): string | null => {
    const holdsControl = flatten(node).some((each) => each !== node && roleOf(each) !== null && nameOf(each) !== "");
    if (node.kind === CELL && holdsControl) {
      return null;
    }
    return roleOf(node);
  },
  /**
   * A control a person can use, or nothing for a disabled one (a row's chevron, a greyed button).
   * @param {PhoneNode} node - The element.
   * @param {string} role - Its role.
   * @param {Walk} walk - The screen.
   * @returns {Found[]} The control, or none.
   */
  findControl = (node: PhoneNode, role: string, walk: Walk): Found[] => {
    const name = nameOf(node),
      value = valueOf(node);
    if (!node.enabled) {
      return [];
    }
    return [{ control: { name, nth: NOTHING, rect: toPixels(hitFrame(node), walk.scale), role, value }, line: controlLine(role, name, value) }];
  },
  /**
   * Finds the controls and text under a node, in reading order. A control stands for
   * everything inside it, as VoiceOver reads it: its own texts are already its name.
   * @param {PhoneNode} node - Where to start.
   * @param {Walk} walk - The screen.
   * @returns {Found[]} What is on screen there.
   */
  findAll = (node: PhoneNode, walk: Walk): Found[] => {
    const role = roleHere(node),
      name = nameOf(node);
    if (SKIPPED.has(node.kind) || (name !== "" && !visible(node, walk))) {
      return [];
    }
    if (role !== null && name !== "") {
      return findControl(node, role, walk);
    }
    if (node.kind === STATIC_TEXT && name !== "") {
      return [{ control: null, line: `- text ${JSON.stringify(name)}` }];
    }
    return node.children.flatMap((child) => findAll(child, walk));
  },
  /**
   * Numbers controls that share a role and name, in reading order, and drops exact
   * repeats: XCTest sometimes reports one button twice in the same place.
   * @param {Found[]} found - The walk's findings.
   * @returns {Found[]} The same, with each control's `nth` set and repeats removed.
   */
  numbered = (found: Found[]): Found[] => {
    const seen: PhoneControl[] = [];
    return found.flatMap((each) => {
      const { control } = each,
        same = seen.filter((other) => control !== null && other.role === control.role && other.name === control.name),
        repeat = same.some((other) => JSON.stringify(other.rect) === JSON.stringify(control?.rect));
      if (!control) {
        return [each];
      }
      if (repeat) {
        return [];
      }
      seen.push({ ...control, nth: same.length });
      return [{ control: { ...control, nth: same.length }, line: each.line }];
    });
  },
  /**
   * The screen's name: the navigation bar's title, else the app's name.
   * @param {PhoneNode} app - The application element.
   * @returns {string} Where the app is.
   */
  whereIn = (app: PhoneNode): string => {
    const bar = flatten(app).find((node) => node.kind === NAVIGATION_BAR),
      title = flatten(bar ?? app).find((node) => node.kind === STATIC_TEXT && nameOf(node) !== "");
    if (bar && bar.identifier.trim() !== "") {
      return bar.identifier.trim();
    }
    if (bar && title) {
      return nameOf(title);
    }
    return nameOf(app);
  },
  /**
   * Reads one app's screen.
   * @param {PhoneNode} app - The application element.
   * @param {number} scale - Pixels per point.
   * @returns {PhoneScreen} The screen.
   */
  readApp = (app: PhoneNode, scale: number): PhoneScreen => {
    const covers = flatten(app).filter((node) => COVERS.has(node.kind)),
      found = numbered(findAll(app, { covers, scale, screen: app.frame }));
    return {
      controls: found.flatMap((each) => [each.control ?? []].flat()),
      points: { height: app.frame.height, width: app.frame.width },
      text: found.map((each) => each.line).join("\n"),
      where: whereIn(app),
    };
  },
  /**
   * Reads a screen from the driver's hierarchy.
   * @param {unknown} body - What the driver's `/viewHierarchy` answered, parsed.
   * @param {number} scale - Pixels per point, so control rects match the footage.
   * @returns {PhoneScreen} The controls, the text and where the app is.
   */
  readScreen = (body: unknown, scale: number): PhoneScreen => {
    const app = flatten(parseTree(body)).find((node) => node.kind === APPLICATION);
    if (!app) {
      throw new Error("The phone's view hierarchy has no app in it: is the app open on the simulator?");
    }
    return readApp(app, scale);
  };

export { readScreen };
export type { PhoneControl, PhoneScreen };
