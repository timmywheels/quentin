/**
 * What the tests of `quentin()` share: a config on a fake surface with the real plain preset,
 * two scenarios (scripted and goal), a renderer and a sink that keep what they are given, and
 * a projects folder of its own for each test.
 */
import type { Action, Control, Timeline } from "#formats/timeline";
import type { Decision, Director, Output, Renderer, Sink, Turn } from "#contracts/plugins";
import { control, fakeDirector, fakeSurface } from "#core/run-fixture";
import { readFile, writeFile } from "node:fs/promises";
import type { QuentinConfig } from "#core/config";
import type { Scenario } from "#formats/scenario";
import { plain } from "#presets/plain";

/** What a sink was sent, with each output's text as read from the store it was given. */
interface Sent {
  about: { timeline: string; title: string };
  outputs: Output[];
  texts: string[];
}

const ADD: Action = { kind: "click", target: { name: "Add customer", role: "button" } },
  NAME: Action = { kind: "type", target: { name: "Name", role: "textbox" }, text: "Omar" },
  SAVE: Action = { kind: "click", target: { name: "Save", role: "button" } },
  SECOND_ROW = 1,
  BY_JUDGE = { kind: "judge", model: "fake" } as const,
  STUCK: Decision = { kind: "stuck", reason: "No model in this test." },
  SCRIPTED: Scenario = {
    goal: "Add a customer called Omar and save.",
    id: "add-customer",
    outcome: "Omar is in the customer list.",
    start: "/customers",
    steps: [
      { do: ADD, say: "Start from your customer list.", why: "open the form" },
      { do: NAME, say: "Type their name.", why: "enter the name" },
      { do: SAVE, why: "save the customer" },
    ],
    surface: "fake",
    title: "Add a customer",
  },
  AGENT: Scenario = {
    goal: SCRIPTED.goal,
    id: "add-customer-agent",
    outcome: SCRIPTED.outcome,
    start: "/customers",
    surface: "fake",
    title: "Add a customer, by itself",
  },
  /** What a director picks on the goal scenario: open the form, save, done. */
  AGENT_PICKS: Decision[] = [
    { action: ADD, by: BY_JUDGE, kind: "act", why: "open the form" },
    { action: SAVE, by: BY_JUDGE, kind: "act", why: "save" },
    { evidence: "Omar is listed.", kind: "done" },
  ],
  /**
   * The name of the control an action was aimed at.
   * @param {Action | undefined} action - The action.
   * @returns {string} Its target's name, or "" for none.
   */
  targetName = (action?: Action): string => {
    if (action && "target" in action && "name" in action.target) {
      return action.target.name;
    }
    return "";
  },
  /**
   * What the fake app shows: the list, the form once Add customer is clicked, the list once saved.
   * Compared by name, since a replay's actions come back from JSON as new objects.
   * @param {readonly Action[]} performed - What has been done so far.
   * @returns {{ controls: Control[]; where: string }} The screen.
   */
  shows = (performed: readonly Action[]): { controls: Control[]; where: string } => {
    const on = targetName(performed.at(-SECOND_ROW));
    if (on === "Add customer" || on === "Name") {
      return { controls: [control("textbox", "Name"), control("button", "Save", SECOND_ROW)], where: "/customers/new" };
    }
    return { controls: [control("button", "Add customer")], where: "/customers" };
  },
  /**
   * A director that makes the given picks in order, then says stuck.
   * @param {Decision[]} picks - Its decisions.
   * @param {Turn[]} asked - Where each turn it is asked about goes.
   * @returns {Director} The director.
   */
  picking = (picks: Decision[], asked: Turn[] = []): Director => fakeDirector((_turn, index) => picks[index] ?? STUCK, asked),
  /**
   * A config on the fake surface with the plain preset, no renderers, and a director that is stuck.
   * @param {string} dir - Where its projects live.
   * @param {Partial<QuentinConfig>} overrides - What this test changes.
   * @returns {QuentinConfig} The config.
   */
  configIn = (dir: string, overrides: Partial<QuentinConfig> = {}): QuentinConfig => ({
    brand: { name: "Acme" },
    dir,
    director: picking([]),
    preset: plain(),
    renderers: [],
    scenarios: [SCRIPTED, AGENT],
    surfaces: { fake: () => fakeSurface({ shows }).surface },
    ...overrides,
  }),
  /**
   * A renderer that writes the composition's caption texts as `renders/<id>.txt`.
   * @returns {Renderer} The renderer.
   */
  captionsRenderer = (): Renderer => ({
    formats: ["txt"],
    render: async (built, format, store) => {
      const text = (built.composition?.captions ?? []).map((caption) => caption.text).join("\n"),
        asset = await store.put(`renders/${built.timeline.id}.${format}`, new TextEncoder().encode(text));
      return asset;
    },
  }),
  /**
   * A sink that keeps what it was sent, reading each output from the store it is given.
   * @param {Sent[]} sent - Where each publish goes.
   * @returns {Sink} The sink.
   */
  keepingSink = (sent: Sent[]): Sink => ({
    publish: async (outputs, about, store) => {
      const texts = await Promise.all(outputs.map(async ({ asset }) => new TextDecoder().decode(await store.get(asset))));
      sent.push({ about, outputs, texts });
      return { url: "https://films.example/add-customer" };
    },
  }),
  /**
   * Adds a line to a saved script.json, as a person editing it would.
   * @param {string} file - The script's file.
   * @param {object} line - The line to add.
   * @returns {Promise<void>} Resolves once the file is written.
   */
  addLine = async (file: string, line: object): Promise<void> => {
    const script: unknown = JSON.parse(await readFile(file, "utf8"));
    if (typeof script !== "object" || script === null || !("lines" in script) || !Array.isArray(script.lines)) {
      throw new TypeError(`${file} should hold a script.`);
    }
    await writeFile(file, JSON.stringify({ ...script, lines: [...(script.lines as unknown[]), line] }));
  },
  /**
   * Who decided each action of a timeline.
   * @param {Timeline} timeline - The timeline.
   * @returns {string[]} Each action's `by.kind`, in order.
   */
  deciders = (timeline: Timeline): string[] => timeline.events.flatMap((event) => {
    if (event.kind === "action") {
      return [event.by.kind];
    }
    return [];
  }),
  /**
   * The id of a timeline's last action.
   * @param {Timeline} timeline - The timeline.
   * @returns {string} The id, or "" when it has no actions.
   */
  lastActionId = (timeline: Timeline): string => {
    const last = timeline.events.findLast((event) => event.kind === "action");
    if (last?.kind !== "action") {
      return "";
    }
    return last.id;
  };

export { AGENT, AGENT_PICKS, SCRIPTED, addLine, captionsRenderer, configIn, deciders, keepingSink, lastActionId, picking };
export type { Sent };
