/**
 * What each action is on a phone, as Maestro commands: where a target is and the tap that
 * reaches it, typing that replaces a field's text, a scroll as a drag, a key or the back
 * gesture. Pure, so every gesture is tested without a simulator.
 */
import type { PhoneControl, PhoneScreen } from "#adapters/phone-screen";
import type { Point, Size, Target } from "#formats/timeline";
import { eraseYaml, keyYaml, swipeYaml, tapYaml, typeYaml } from "#adapters/phone-flow";
import type { Performed } from "#contracts/plugins";
import { centre } from "#core/geometry";

/** Where a target is: the point to tap in screen points, and what the timeline records. */
interface Located {
  control: PhoneControl | null;
  /** Where typing taps: the field's trailing end, so the cursor lands after its text. */
  end: { pointer: Point; tap: Point };
  performed: Performed;
  tap: Point;
}

const HALF = 2,
  FIRST = 0,
  COUNT_FROM_ONE = 1,
  /** Slow enough that iOS doesn't fling the content further than the distance asked. */
  SWIPE_MS = 800,
  /** A longer drag would start near an edge, where iOS opens Control Centre or goes home. */
  SWIPE_MOST = 0.7,
  /** Going back is a drag that starts at the screen's very left edge, a couple of points in. */
  EDGE = 2,
  /** And ends most of the way across, so the page lets go rather than springing back. */
  BACK_TO = 0.8,
  /**
   * Typing taps this far in from a field's trailing edge, and no further up from its bottom
   * than half a line of text, in points: past the end of the text the field holds, so the
   * cursor lands after it, yet clear of the mic or clear button a field keeps at its end.
   */
  END_INSET = 44,
  HALF_LINE = 11,
  /** What each key a director may press is called in Maestro. "Back" is a gesture, below. */
  KEYS: ReadonlyMap<string, string> = new Map([
    ["backspace", "Backspace"],
    ["delete", "Backspace"],
    ["enter", "Enter"],
    ["home", "Home"],
    ["lock", "Lock"],
    ["return", "Enter"],
    ["volume down", "Volume Down"],
    ["volume up", "Volume Up"],
  ]),
  /**
   * The commands for pressing a key, or going back.
   * @param {string} key - The key's name, in any case ("Enter", "Back").
   * @param {Size} points - The screen in points, for the back gesture.
   * @returns {string} Flow commands.
   */
  pressYaml = (key: string, points: Size): string => {
    const name = key.trim().toLowerCase(),
      known = KEYS.get(name) ?? "",
      middle = points.height / HALF;
    if (name === "back") {
      return swipeYaml({ left: EDGE, top: middle }, { left: points.width * BACK_TO, top: middle }, SWIPE_MS);
    }
    if (known === "") {
      throw new Error(`The phone has no "${key}" key. It can press Back, Enter, Backspace, Home, Lock, Volume Up and Volume Down.`);
    }
    return keyYaml(known);
  },
  /**
   * The drag that scrolls by about this much. A positive amount shows what is further down,
   * as a finger dragging upward does.
   * @param {number} pixels - How far, in the recording's pixels.
   * @param {Size} points - The screen in points.
   * @param {number} scale - Pixels per point.
   * @returns {string} Flow commands.
   */
  scrollYaml = (pixels: number, points: Size, scale: number): string => {
    const most = points.height * SWIPE_MOST,
      distance = Math.max(-most, Math.min(most, pixels / scale)),
      left = points.width / HALF,
      middle = points.height / HALF;
    return swipeYaml({ left, top: middle + distance / HALF }, { left, top: middle - distance / HALF }, SWIPE_MS);
  },
  /**
   * How an error names a target: "button "Save"", and which one when there are several.
   * @param {string} role - The role.
   * @param {string} name - The name.
   * @param {number} nth - Which of those sharing role and name, from 0.
   * @returns {string} The words.
   */
  described = (role: string, name: string, nth: number): string => {
    const words = `${role} named ${JSON.stringify(name)}`;
    if (nth === FIRST) {
      return words;
    }
    return `${words} (number ${String(nth + COUNT_FROM_ONE)})`;
  },
  /**
   * The control a target names.
   * @param {{ name: string; nth?: number; role: string }} target - By role, name and which of several.
   * @param {PhoneScreen} screen - The screen as read just now.
   * @returns {PhoneControl} The control.
   */
  controlFor = (target: { name: string; nth?: number; role: string }, screen: PhoneScreen): PhoneControl => {
    const nth = target.nth ?? FIRST,
      control = screen.controls.find((each) => each.role === target.role && each.name === target.name && each.nth === nth);
    if (!control) {
      throw new Error(`No ${described(target.role, target.name, nth)} on the phone's screen.`);
    }
    return control;
  },
  /**
   * The end of a control's text: inside its trailing edge, on its last line.
   * @param {PhoneControl} control - The control, in the recording's pixels.
   * @param {number} scale - Pixels per point.
   * @returns {Point} The point, in the recording's pixels.
   */
  endOf = (control: PhoneControl, scale: number): Point => {
    const { height, left, top, width } = control.rect,
      across = Math.min(END_INSET * scale, width / HALF),
      down = Math.max(top + height / HALF, top + height - HALF_LINE * scale);
    return { left: Math.round(left + width - across), top: Math.round(down) };
  },
  /**
   * Finds a target on the screen.
   * @param {Target} target - By role and name, or by a point in the recording's pixels.
   * @param {PhoneScreen} screen - The screen as read just now.
   * @param {number} scale - Pixels per point.
   * @returns {Located} Where to tap and what to report.
   */
  locate = (target: Target, screen: PhoneScreen, scale: number): Located => {
    if ("point" in target) {
      const tap = { left: target.point.left / scale, top: target.point.top / scale };
      return { control: null, end: { pointer: target.point, tap }, performed: { pointer: target.point }, tap };
    }
    const control = controlFor(target, screen),
      middle = centre(control.rect),
      end = endOf(control, scale);
    return {
      control,
      end: { pointer: end, tap: { left: end.left / scale, top: end.top / scale } },
      performed: { pointer: { left: Math.round(middle.left), top: Math.round(middle.top) }, rect: control.rect },
      tap: { left: middle.left / scale, top: middle.top / scale },
    };
  },
  /**
   * The command that taps a target.
   * @param {Located} target - The target.
   * @returns {string} Flow commands.
   */
  clickCommands = (target: Located): string => tapYaml(target.tap),
  /**
   * Whether a field holds text that typing has to clear first.
   * @param {Located} field - The field.
   * @returns {boolean} True when it holds some.
   */
  holdsText = (field: Located): boolean => (field.control?.value ?? "") !== "",
  /**
   * What typing reports: the field, and the finger where it tapped: the end of the text the
   * field holds, or its middle when empty.
   * @param {Located} field - The field.
   * @returns {Performed} The pointer and rect.
   */
  typed = (field: Located): Performed => {
    if (holdsText(field)) {
      return { ...field.performed, pointer: field.end.pointer };
    }
    return field.performed;
  },
  /**
   * The commands that type into a field: tap the end of its text, clear what it holds, type.
   * Typing replaces, as it does in a browser. Erasing deletes before the cursor, so the tap
   * is at the text's end: a tap in the middle would leave the rest of the old text behind.
   * An empty field is tapped in the middle: its end holds the dictation button.
   * @param {Located} field - The field.
   * @param {string} text - What to type.
   * @returns {string} Flow commands.
   */
  typeCommands = (field: Located, text: string): string => {
    const old = field.control?.value ?? "";
    if (!holdsText(field)) {
      return tapYaml(field.tap) + typeYaml(text);
    }
    return tapYaml(field.end.tap) + eraseYaml(old.length) + typeYaml(text);
  };

export { clickCommands, locate, pressYaml, scrollYaml, typeCommands, typed };
export type { Located };
