/**
 * Reading the screen the way a screen reader does. Playwright's aria snapshot is the
 * screen's text; its buttons, links and fields are the controls a director may pick, by
 * role and exact name. This is the one place that knows how the snapshot writes them, and
 * how a role and name lead back to an element on the page.
 */
import type { Control, Rect } from "#formats/timeline";
import type { Frame, Locator, Page } from "playwright";

/** The roles Playwright's getByRole takes. */
type ControlRole = Parameters<Page["getByRole"]> extends [infer Role, ...unknown[]] ? Role : never;

/** A box as Playwright measures it. */
type Box = NonNullable<Awaited<ReturnType<Locator["boundingBox"]>>>;

/** A control as the snapshot names it, before it is found on the page. */
interface Named {
  name: string;
  /** Which of the controls sharing this role and name, counted from 0 in reading order. */
  nth: number;
  role: ControlRole;
}

/** How an action names an element: by role and exact name, and which of several. */
interface ByRole {
  name: string;
  nth?: number;
  role: string;
}

const CONTROL_ROLE_LIST: readonly ControlRole[] = [
    "button",
    "checkbox",
    "combobox",
    "link",
    "menuitem",
    "option",
    "radio",
    "searchbox",
    "spinbutton",
    "switch",
    "tab",
    "textbox",
  ],
  /** The roles a person acts on. Everything else in the snapshot is text to read. */
  CONTROL_ROLES: ReadonlySet<string> = new Set(CONTROL_ROLE_LIST),
  FIRST = 0,
  NEXT = 1,
  NONE = 0,
  /* It was in the snapshot a moment ago, so a control's box is there at once or not at all. */
  BOX_TIMEOUT_MS = 1000,
  /* A snapshot line is "- " and an entry: a role, an optional quoted name, then attributes,
     a colon, or the end. */
  ENTRY = /^\s*- (?<entry>.*)$/u,
  KEY = /^(?<role>[a-z]+)(?: (?<name>"(?:[^"\\]|\\.)*"))?/u,
  /* YAML single-quotes an entry when its name holds characters like ": " it would misread,
     and doubles any quote inside. */
  YAML_QUOTED = /^'(?<inner>(?:[^']|'')*)'/u,
  YAML_QUOTE = "'",
  /**
   * Whether a role is one a person acts on.
   * @param {string} role - An ARIA role.
   * @returns {boolean} True for buttons, links, fields and the like.
   */
  isControlRole = (role: string): role is ControlRole => CONTROL_ROLES.has(role),
  /**
   * A snapshot entry with YAML's quoting taken off.
   * @param {string} entry - What follows "- " on a snapshot line.
   * @returns {string} The entry with its role and name readable.
   */
  unquote = (entry: string): string => {
    if (!entry.startsWith(YAML_QUOTE)) {
      return entry;
    }
    return (YAML_QUOTED.exec(entry)?.groups?.inner ?? "").replaceAll(`${YAML_QUOTE}${YAML_QUOTE}`, YAML_QUOTE);
  },
  /**
   * The control a snapshot line names, if it names one.
   * @param {string} line - One line of an aria snapshot.
   * @returns {{ name: string; role: ControlRole } | null} Its role and name; null for text, containers and unnamed controls.
   */
  control = (line: string): { name: string; role: ControlRole } | null => {
    const entry = ENTRY.exec(line)?.groups?.entry ?? "",
      key = KEY.exec(unquote(entry))?.groups,
      role = key?.role ?? "",
      quoted = key?.name ?? "";
    /* An unnamed control can't be targeted by name, and a director couldn't say what it does. */
    if (!isControlRole(role) || quoted === "") {
      return null;
    }
    /* The name is written as a JSON string: quotes and backslashes escaped. */
    return { name: String(JSON.parse(quoted)), role };
  },
  /**
   * The controls in an aria snapshot, in reading order, with `nth` telling apart those
   * that share a role and name.
   * @param {string} text - From `locator.ariaSnapshot()`.
   * @returns {Named[]} Each control's role, name and nth.
   */
  snapshotControls = (text: string): Named[] => {
    const found = text.split("\n").flatMap((line) => {
        const named = control(line);
        if (named) {
          return [named];
        }
        return [];
      }),
      seen = new Map<string, number>();
    return found.map(({ name, role }) => {
      const key = `${role} ${JSON.stringify(name)}`,
        nth = seen.get(key) ?? FIRST;
      seen.set(key, nth + NEXT);
      return { name, nth, role };
    });
  },
  /**
   * A box in whole pixels, so timelines read and diff cleanly.
   * @param {Box} box - From Playwright, in fractional pixels.
   * @returns {Rect} The same box, rounded.
   */
  rounded = (box: Box): Rect => ({
    height: Math.round(box.height),
    left: Math.round(box.x),
    top: Math.round(box.y),
    width: Math.round(box.width),
  }),
  /**
   * Every element in a page or frame that a role and exact name point at, in reading order.
   * @param {Frame | Page} scope - The page, or one of its frames.
   * @param {ByRole} target - The role and exact name; its `nth` is not used.
   * @returns {Locator} The elements.
   */
  matching = (scope: Frame | Page, target: ByRole): Locator => {
    if (!isControlRole(target.role)) {
      throw new Error(`"${target.role}" is not a role this surface acts on: use one of ${CONTROL_ROLE_LIST.join(", ")}.`);
    }
    return scope.getByRole(target.role, { exact: true, name: target.name });
  },
  /**
   * The control an element's aria snapshot starts with: the element itself when it has a role.
   * @param {string} text - From `locator.ariaSnapshot()` on the focused element.
   * @returns {Pick<Control, "name" | "role"> | null} Its role and name; null when it isn't a named control.
   */
  focusedControl = (text: string): Pick<Control, "name" | "role"> | null => control(text.split("\n").at(FIRST) ?? ""),
  /**
   * The control with keyboard focus, read the way the controls are, so a never-list matches it
   * by the same name. Focus inside a frame isn't seen: the page's own focus is the frame.
   * @param {Page} page - The page.
   * @returns {Promise<Pick<Control, "name" | "role"> | null>} Its role and name, or null when nothing named has focus.
   */
  focusedOn = async (page: Page): Promise<Pick<Control, "name" | "role"> | null> => {
    const focus = page.locator("*:focus").first();
    /* Counted first: a snapshot of nothing would wait out its timeout on every read. */
    if ((await focus.count()) === NONE) {
      return null;
    }
    return focusedControl(await focus.ariaSnapshot({ timeout: BOX_TIMEOUT_MS }).catch(() => ""));
  };

export { focusedControl, focusedOn, matching, rounded, snapshotControls };
export type { ByRole, ControlRole, Named };
