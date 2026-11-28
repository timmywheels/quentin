/**
 * The view hierarchy Maestro's iOS driver reports: XCTest's snapshot of every element, with
 * its kind. This file checks that JSON on the way in, turns it into PhoneNodes, and names
 * the kinds the phone reads; phone-screen.ts turns the nodes into a screen.
 */
import { fieldsOf, isRecord } from "#core/json";
import type { PhoneNode } from "#adapters/phone-node";

/* XCUIElement.ElementType raw values: https://developer.apple.com/documentation/xctest/xcuielement/elementtype */
const APPLICATION = 2,
  BUTTON = 9,
  RADIO_BUTTON = 10,
  CHECK_BOX = 12,
  TOOLBAR_BUTTON = 17,
  KEYBOARD = 19,
  NAVIGATION_BAR = 21,
  TAB_BAR = 22,
  TOOLBAR = 24,
  STATUS_BAR = 25,
  SLIDER = 33,
  SWITCH = 40,
  TOGGLE = 41,
  LINK = 42,
  SEARCH_FIELD = 45,
  STATIC_TEXT = 48,
  TEXT_FIELD = 49,
  SECURE_TEXT_FIELD = 50,
  TEXT_VIEW = 52,
  CELL = 75,
  TAB = 80,
  /** The role a person would call each kind of control by, in the browser's words. */
  ROLES: ReadonlyMap<number, string> = new Map([
    [BUTTON, "button"],
    [RADIO_BUTTON, "radio"],
    [CHECK_BOX, "checkbox"],
    [TOOLBAR_BUTTON, "button"],
    [SLIDER, "slider"],
    [SWITCH, "switch"],
    [TOGGLE, "switch"],
    [LINK, "link"],
    [SEARCH_FIELD, "textbox"],
    [TEXT_FIELD, "textbox"],
    [SECURE_TEXT_FIELD, "textbox"],
    [TEXT_VIEW, "textbox"],
    /* A table or list row: what a person taps to go somewhere, like a link in a web page's list. */
    [CELL, "button"],
    [TAB, "tab"],
  ]),
  /** Drawn over whatever scrolls beneath them, so content there can't be tapped. */
  COVERS: ReadonlySet<number> = new Set([KEYBOARD, NAVIGATION_BAR, TAB_BAR, TOOLBAR]),
  /** The status bar is the phone's, not the app's; the keyboard's keys are typed with, not tapped. */
  SKIPPED: ReadonlySet<number> = new Set([KEYBOARD, STATUS_BAR]),
  SWITCHES: ReadonlySet<number> = new Set([SWITCH, TOGGLE]),
  /**
   * A string field of an element, or "" when it has none.
   * @param {Record<string, unknown>} fields - The element's JSON.
   * @param {string} key - The field.
   * @returns {string} Its text.
   */
  text = (fields: Record<string, unknown>, key: string): string => {
    const value = fields[key];
    if (typeof value === "string") {
      return value;
    }
    return "";
  },
  /**
   * The entries of a JSON array, or none when the value isn't one.
   * @param {unknown} value - Parsed JSON.
   * @returns {unknown[]} Its entries.
   */
  entries = (value: unknown): unknown[] => {
    if (Array.isArray(value)) {
      return value;
    }
    return [];
  },
  /**
   * Reads one number of a frame, which every element has.
   * @param {Record<string, unknown>} frame - The frame's JSON.
   * @param {string} key - "X", "Y", "Width" or "Height".
   * @returns {number} The number.
   */
  measure = (frame: Record<string, unknown>, key: string): number => {
    const value = frame[key];
    if (typeof value !== "number") {
      throw new TypeError(`An element in the phone's view hierarchy has no frame ${key}.`);
    }
    return value;
  },
  /**
   * Turns one element of the driver's JSON, and everything inside it, into PhoneNodes.
   * @param {unknown} value - The element's JSON.
   * @returns {PhoneNode} The node.
   */
  toNode = (value: unknown): PhoneNode => {
    const fields = fieldsOf(value),
      frame = fieldsOf(fields.frame),
      { children, elementType } = fields;
    if (typeof elementType !== "number" || !isRecord(fields.frame)) {
      throw new TypeError("Maestro's driver answered with something that isn't a view hierarchy.");
    }
    return {
      children: entries(children).map((child: unknown) => toNode(child)),
      enabled: fields.enabled === true,
      frame: { height: measure(frame, "Height"), left: measure(frame, "X"), top: measure(frame, "Y"), width: measure(frame, "Width") },
      identifier: text(fields, "identifier"),
      kind: elementType,
      label: text(fields, "label"),
      placeholder: text(fields, "placeholderValue"),
      title: text(fields, "title"),
      value: text(fields, "value"),
    };
  },
  /**
   * Reads what the driver's `/viewHierarchy` answered.
   * @param {unknown} body - The parsed response: `{ axElement }`.
   * @returns {PhoneNode} The root element.
   */
  parseTree = (body: unknown): PhoneNode => toNode(fieldsOf(body).axElement),
  /**
   * Every element under a node, the node first.
   * @param {PhoneNode} node - Where to start.
   * @returns {PhoneNode[]} The node and all its descendants, in reading order.
   */
  flatten = (node: PhoneNode): PhoneNode[] => [node, ...node.children.flatMap((child) => flatten(child))],
  /**
   * The role of an element a person can act on.
   * @param {PhoneNode} node - An element.
   * @returns {string | null} Its role, or null when it is only there to look at.
   */
  roleOf = (node: PhoneNode): string | null => ROLES.get(node.kind) ?? null,
  /**
   * What an element is called: its accessibility label, else its title, else (for a field)
   * the placeholder that says what goes in it.
   * @param {PhoneNode} node - An element.
   * @returns {string} The name, or "" when it has none.
   */
  nameOf = (node: PhoneNode): string => {
    const named = [node.label, node.title].map((each) => each.trim()).find((each) => each !== "") ?? "";
    if (named !== "" || roleOf(node) !== "textbox") {
      return named;
    }
    return node.placeholder.trim();
  };

export { APPLICATION, CELL, COVERS, NAVIGATION_BAR, SKIPPED, STATIC_TEXT, SWITCHES, flatten, nameOf, parseTree, roleOf };
