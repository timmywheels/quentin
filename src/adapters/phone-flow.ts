/**
 * Maestro's flow YAML for each gesture the phone makes. Pure text, so the exact commands are
 * tested without a simulator. Points are the screen's points, as Maestro takes them.
 */
import type { Point } from "#formats/timeline";

/**
 * A flow as Maestro runs it: the app it is for, then its commands.
 * @param {string} app - The bundle id.
 * @param {string} commands - Flow commands as YAML.
 * @returns {string} The whole flow.
 */
const flow = (app: string, commands: string): string => `appId: ${JSON.stringify(app)}\n---\n${commands}`,
  /**
   * A point as Maestro's flow YAML writes it.
   * @param {Point} point - In screen points.
   * @returns {string} "left,top", quoted.
   */
  at = (point: Point): string => `"${String(Math.round(point.left))},${String(Math.round(point.top))}"`,
  /**
   * A tap at a point on the screen.
   * @param {Point} point - In screen points, as Maestro takes them.
   * @returns {string} The command.
   */
  tapYaml = (point: Point): string => `- tapOn:\n    point: ${at(point)}\n`,
  /**
   * Types text into the focused field. JSON's string syntax is valid YAML, quotes and all.
   * Maestro runs any "${...}" in a flow string as JavaScript, so each "${" is escaped as
   * "\${", which Maestro skips and then turns back into a literal "${".
   * @param {string} text - What to type.
   * @returns {string} The command.
   */
  typeYaml = (text: string): string => `- inputText: ${JSON.stringify(text.replaceAll("${", String.raw`\${`))}\n`,
  /**
   * Deletes characters before the cursor.
   * @param {number} count - How many.
   * @returns {string} The command.
   */
  eraseYaml = (count: number): string => `- eraseText: ${String(count)}\n`,
  /**
   * A drag from one point to another.
   * @param {Point} from - Where the finger lands, in points.
   * @param {Point} to - Where it lifts, in points.
   * @param {number} ms - How long the drag takes.
   * @returns {string} The command.
   */
  swipeYaml = (from: Point, to: Point, ms: number): string =>
    `- swipe:\n    start: ${at(from)}\n    end: ${at(to)}\n    duration: ${String(ms)}\n`,
  /**
   * Presses one of the keys Maestro knows.
   * @param {string} key - Its Maestro name ("Enter", "Home").
   * @returns {string} The command.
   */
  keyYaml = (key: string): string => `- pressKey: ${key}\n`;

export { eraseYaml, flow, keyYaml, swipeYaml, tapYaml, typeYaml };
