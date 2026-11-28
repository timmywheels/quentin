/**
 * The writer director: a model that calls tools, one action per turn, like a careful person
 * at the keyboard. It sees the screen as text, the values to type and what it has done, and
 * answers with a tool call that becomes the next action, or done, or stuck.
 */
import type { Action, Target } from "#formats/timeline";
import type { Decision, Director, Turn } from "#contracts/plugins";
import type { Tool, ToolCall, Writer } from "#contracts/models";
import { describeAction, describeStep, describeTarget } from "#core/actions";

/** Makes an action from a tool call's input, or null when the input doesn't fit. */
type Build = (input: Record<string, unknown>) => Action | null;

const NONE = 0,
  ONE = 1,
  // Names no product: the same prompt drives any app.
  SYSTEM = [
    "You are using this app for the first time, as a careful person would, to reach a goal.",
    "Take one action at a time with the tools. Use only controls on the current screen, named by their role and exact name.",
    "Never type a web address or take a shortcut a person wouldn't: find the way through the screens.",
    "When the outcome is on screen, call done with what shows it. If you can't go on, call stuck and say why.",
  ].join(" "),
  /**
   * A JSON Schema property.
   * @param {string} type - Its JSON type: "string" or "integer".
   * @param {string} description - What it holds.
   * @returns {Record<string, string>} The property.
   */
  property = (type: string, description: string): Record<string, string> => ({ description, type }),
  TARGET = {
    name: property("string", "The control's exact name, as on screen."),
    // The same numbering the prompt's control list shows: "(number 2)" is nth 2.
    nth: property("integer", "Which one, by the number shown beside it on screen (1 for the first), when several share the role and name."),
    role: property("string", "The control's role, as on screen: button, link, textbox..."),
  },
  WHY = { why: property("string", "What this step is for, in a few plain words.") },
  /**
   * A tool the writer can call, every property required but `nth`.
   * @param {string} name - The tool's name.
   * @param {string} description - When to use it.
   * @param {Record<string, unknown>} properties - Its input's properties.
   * @returns {Tool} The tool.
   */
  tool = (name: string, description: string, properties: Record<string, unknown>): Tool => ({
    description,
    input: { properties, required: Object.keys(properties).filter((key) => key !== "nth"), type: "object" },
    name,
  }),
  TOOLS = [
    tool("click", "Click a control on screen.", { ...TARGET, ...WHY }),
    tool("type", "Type text into a field on screen.", { ...TARGET, text: property("string", "Exactly what to type."), ...WHY }),
    tool("press", "Press a key, such as Enter or Escape.", { key: property("string", "The key's name."), ...WHY }),
    tool("scroll", "Scroll the screen.", { pixels: property("integer", "How far: positive scrolls down, negative up."), ...WHY }),
    tool("wait", "Wait for the screen to finish changing.", { ms: property("integer", "How long, in milliseconds."), ...WHY }),
    tool("done", "The outcome is on screen now.", { evidence: property("string", "What on screen shows it.") }),
    tool("stuck", "You can't go on.", { reason: property("string", "Why, in a sentence.") }),
  ],
  /**
   * The upload tool, when the surface can upload and has files to choose. Its file is one of
   * those files: never a path the writer makes up, which a page's text could talk it into.
   * @param {Turn} turn - The turn.
   * @returns {Tool[]} The tool, or nothing.
   */
  uploadTools = (turn: Turn): Tool[] => {
    if (!turn.actions.includes("upload") || turn.uploads.length === NONE) {
      return [];
    }
    return [tool("upload", "Choose a file in a file control on screen.", { ...TARGET, file: { description: "The file, one of those listed.", enum: turn.uploads, type: "string" }, ...WHY })];
  },
  /**
   * The tools offered on a turn: those the surface can do, then done and stuck.
   * @param {Turn} turn - The turn.
   * @returns {Tool[]} The tools.
   */
  toolsFor = (turn: Turn): Tool[] => [
    ...TOOLS.filter(({ name }) => turn.actions.some((kind) => kind === name)),
    ...uploadTools(turn),
    ...TOOLS.filter(({ name }) => name === "done" || name === "stuck"),
  ],
  /**
   * A text input, or null when the writer left it out or sent something else.
   * @param {Record<string, unknown>} input - A tool call's input.
   * @param {string} key - The property.
   * @returns {string | null} The text.
   */
  stringIn = (input: Record<string, unknown>, key: string): string | null => {
    const value = input[key];
    if (typeof value === "string") {
      return value;
    }
    return null;
  },
  /**
   * Words a person wrote, or null when the writer left them out or sent only blanks.
   * @param {Record<string, unknown>} input - A tool call's input.
   * @param {string} key - The property.
   * @returns {string | null} The text.
   */
  wordsIn = (input: Record<string, unknown>, key: string): string | null => {
    const value = stringIn(input, key);
    if (value === null || value.trim() === "") {
      return null;
    }
    return value;
  },
  /**
   * A number input, or null when the writer left it out or sent something else.
   * @param {Record<string, unknown>} input - A tool call's input.
   * @param {string} key - The property.
   * @returns {number | null} The number.
   */
  numberIn = (input: Record<string, unknown>, key: string): number | null => {
    const value = input[key];
    if (typeof value === "number") {
      return value;
    }
    return null;
  },
  /**
   * Makes an action from a value the input must have.
   * @param {Value | null} value - The value, or null when it is missing.
   * @param {(value: Value) => Action | null} make - Makes the action.
   * @returns {Action | null} The action, or null when the value is missing.
   */
  given = <Value>(value: Value | null, make: (value: Value) => Action | null): Action | null => {
    if (value === null) {
      return null;
    }
    return make(value);
  },
  /**
   * The target a tool call names by role, name and (optionally) its number on screen. The
   * writer counts from 1, as the prompt does; a target counts from 0.
   * @param {Record<string, unknown>} input - A tool call's input.
   * @returns {Target | null} The target, or null when the role or name is missing.
   */
  targetIn = (input: Record<string, unknown>): Target | null => {
    const name = stringIn(input, "name"),
      shown = numberIn(input, "nth"),
      role = stringIn(input, "role");
    if (name === null || role === null) {
      return null;
    }
    if (shown === null || shown <= ONE) {
      return { name, role };
    }
    return { name, nth: shown - ONE, role };
  },
  // A Map, not an object, so a tool called "constructor" finds nothing.
  BUILDS = new Map<string, Build>([
    ["click", (input): Action | null => given(targetIn(input), (target) => ({ kind: "click", target }))],
    ["press", (input): Action | null => given(stringIn(input, "key"), (key) => ({ key, kind: "press" }))],
    ["scroll", (input): Action | null => given(numberIn(input, "pixels"), (pixels) => ({ kind: "scroll", pixels }))],
    [
      "type",
      (input): Action | null =>
        given(targetIn(input), (target) => given(stringIn(input, "text"), (typed) => ({ kind: "type", target, text: typed }))),
    ],
    [
      "upload",
      (input): Action | null =>
        given(targetIn(input), (target) => given(stringIn(input, "file"), (file) => ({ file, kind: "upload", target }))),
    ],
    ["wait", (input): Action | null => given(numberIn(input, "ms"), (ms) => ({ kind: "wait", ms }))],
  ]),
  /**
   * A writer's tool call as a decision. A tool it wasn't offered is refused here, not left to
   * the writer's vendor, so a surface is never asked to do what it can't.
   * @param {ToolCall} call - The tool it picked and its input.
   * @param {string} model - The writer's model, recorded on the action.
   * @param {string[]} offered - The names of the tools it was offered.
   * @returns {Decision} The decision; stuck when the call doesn't make an action.
   */
  fromCall = (call: ToolCall, model: string, offered: readonly string[]): Decision => {
    const { input } = call,
      action = BUILDS.get(call.tool)?.(input) ?? null;
    if (call.tool === "done") {
      return { evidence: wordsIn(input, "evidence") ?? "The writer saw the outcome on screen.", kind: "done" };
    }
    if (call.tool === "stuck") {
      return { kind: "stuck", reason: wordsIn(input, "reason") ?? "The writer stopped without saying why." };
    }
    if (!offered.includes(call.tool)) {
      return { kind: "stuck", reason: `The writer called "${call.tool}", which isn't one of the tools offered (${offered.join(", ")}).` };
    }
    if (!action) {
      return { kind: "stuck", reason: `The writer called "${call.tool}" with input it doesn't take: ${JSON.stringify(input)}` };
    }
    return { action, by: { kind: "writer", model }, kind: "act", why: wordsIn(input, "why") ?? describeAction(action) };
  },
  /**
   * A titled block of the prompt, or nothing when it has no lines.
   * @param {string} title - The block's title.
   * @param {string[]} lines - Its lines.
   * @returns {string[]} The block.
   */
  section = (title: string, lines: string[]): string[] => {
    if (lines.length === NONE) {
      return [];
    }
    return ["", title, ...lines];
  },
  /**
   * What the writer is told on each turn: the goal, the screen, the values and what it did.
   * @param {Turn} turn - The turn.
   * @returns {string} The prompt.
   */
  promptFor = (turn: Turn): string =>
    [
      `Goal: ${turn.goal}`,
      `Done when this is on screen: ${turn.outcome}`,
      "",
      `The screen, at ${turn.screen.where}:`,
      turn.screen.text,
      ...section(
        "Controls on screen:",
        turn.screen.controls.map((control) => `- ${describeTarget(control)}`),
      ),
      ...section(
        "Values to type, exactly as written:",
        Object.entries(turn.values).map(([name, value]) => `- ${name}: ${value}`),
      ),
      ...section(
        "Never touch a control whose name matches:",
        turn.never.map((pattern) => `- ${String(pattern)}`),
      ),
      ...section(
        "What you've done so far:",
        turn.history.map((event, index) => `${String(index + ONE)}. ${describeStep(event)}`),
      ),
      "",
      "Choose the next action.",
    ].join("\n"),
  /**
   * A director that hands each turn to a writer as a tool call. It is offered only the tools
   * the surface can do, plus done and stuck; upload only with the files it may choose.
   * @param {Writer} writer - The writer (a model that calls tools).
   * @returns {Director} The director.
   */
  writerDirector = (writer: Writer): Director => ({
    decide: async (turn) => {
      const tools = toolsFor(turn),
        call = await writer.call({ prompt: promptFor(turn), system: SYSTEM, tools });
      return fromCall(
        call,
        writer.model,
        tools.map(({ name }) => name),
      );
    },
  });

export { writerDirector };
