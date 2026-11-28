import type { Decision, Turn } from "#contracts/plugins";
import { control, eventOf, fakeWriter, turnWith } from "#core/run-fixture";
import { describe, expect, it } from "vitest";
import type { ToolCall } from "#contracts/models";
import { writerDirector } from "#core/writer-director";

type Requests = Parameters<typeof fakeWriter>[1];

const FORM = { controls: [control("textbox", "Name"), control("button", "Save", 1)], screenshot: { path: "s.png", sha256: "0" }, text: '- textbox "Name"\n- button "Save"', where: "/customers/new" },
  ON_FORM = turnWith({ screen: FORM }),
  EVERY_ACTION = { ...ON_FORM, actions: ["click", "type", "press", "upload", "scroll", "wait"], uploads: ["logo.png"] } satisfies Turn,
  BY = { kind: "writer", model: "fake-writer" },
  /**
   * What a writer director decides when its writer makes one call.
   * @param {ToolCall} call - The writer's call.
   * @param {Turn} turn - The turn.
   * @param {Requests} requests - Where the writer keeps what it was asked.
   * @returns {Promise<Decision>} The decision.
   */
  decisionFor = async (call: ToolCall, turn: Turn = ON_FORM, requests: Requests = []): Promise<Decision> => {
    const decision = await writerDirector(fakeWriter([call], requests)).decide(turn);
    return decision;
  },
  /**
   * What several single calls each decide.
   * @param {ToolCall[]} calls - The calls.
   * @param {Turn} turn - The turn each is made on.
   * @returns {Promise<Decision[]>} The decisions, in order.
   */
  decisionsFor = async (calls: ToolCall[], turn: Turn = ON_FORM): Promise<Decision[]> => {
    const decisions = await Promise.all(calls.map(async (call) => {
      const decision = await decisionFor(call, turn);
      return decision;
    }));
    return decisions;
  };

describe("writerDirector: what the writer is given", () => {
  it("offers only the tools the surface can do, plus done and stuck", async () => {
    expect.assertions(2);
    const requests: Requests = [];
    await decisionFor({ input: { evidence: "listed" }, tool: "done" }, { ...ON_FORM, actions: ["click", "type"] }, requests);
    expect(requests[0]?.tools.map(({ name }) => name)).toStrictEqual(["click", "type", "done", "stuck"]);
    expect(requests[0]?.tools[0]?.input).toMatchObject({ required: ["name", "role", "why"], type: "object" });
  }, 1000);

  it("offers upload only with files to choose, and the file as one of them, never a path of its own", async () => {
    expect.assertions(2);
    const none: Requests = [],
      some: Requests = [];
    await decisionFor({ input: {}, tool: "done" }, { ...EVERY_ACTION, uploads: [] }, none);
    await decisionFor({ input: {}, tool: "done" }, { ...EVERY_ACTION, uploads: ["logo.png", "photos/van.png"] }, some);
    expect([...none, ...some].map(({ tools }) => tools.map(({ name }) => name))).toStrictEqual([
      ["click", "type", "press", "scroll", "wait", "done", "stuck"],
      ["click", "type", "press", "scroll", "wait", "upload", "done", "stuck"],
    ]);
    expect(some[0]?.tools.find(({ name }) => name === "upload")?.input).toMatchObject({ properties: { file: { enum: ["logo.png", "photos/van.png"], type: "string" } } });
  }, 1000);

  it("gives the same short system prompt for every app: careful, one action at a time, no shortcuts", async () => {
    expect.assertions(3);
    const customers: Requests = [],
      flights: Requests = [];
    await decisionFor({ input: {}, tool: "done" }, ON_FORM, customers);
    await decisionFor({ input: {}, tool: "done" }, turnWith({ goal: "Book a flight to Lisbon", outcome: "A ticket" }), flights);
    expect(customers[0]?.system).toBe(flights[0]?.system);
    expect(customers[0]?.system).toContain("for the first time, as a careful person would");
    expect(customers[0]?.system).toContain("Never type a web address");
  }, 1000);
});

describe("writerDirector: the prompt", () => {
  it("tells the writer the goal, the screen, the values, the never-list and what it has done", async () => {
    expect.assertions(1);
    const requests: Requests = [],
      history = [eventOf({ kind: "click", target: { name: "Add customer", role: "button" } }), eventOf({ key: "Enter", kind: "press" }, { error: "Nothing focused", ok: false })];
    await decisionFor({ input: {}, tool: "done" }, { ...ON_FORM, history, never: [/delete/iu], values: { name: "Omar" } }, requests);
    expect(requests[0]?.prompt).toBe(
      [
        "Goal: Add a customer called Omar",
        "Done when this is on screen: Omar is in the customer list",
        "",
        "The screen, at /customers/new:",
        '- textbox "Name"\n- button "Save"',
        "",
        "Controls on screen:",
        '- textbox "Name"',
        '- button "Save"',
        "",
        "Values to type, exactly as written:",
        "- name: Omar",
        "",
        "Never touch a control whose name matches:",
        "- /delete/iu",
        "",
        "What you've done so far:",
        '1. click button "Add customer"',
        "2. press Enter (failed: Nothing focused)",
        "",
        "Choose the next action.",
      ].join("\n"),
    );
  }, 1000);
});

describe("writerDirector: what its calls become", () => {
  it("maps each action tool onto an action, decided by the writer", async () => {
    expect.assertions(1);
    const target = { name: "Name", role: "textbox" };
    await expect(
      decisionsFor([
        { input: { ...target, nth: 2, why: "pick the second" }, tool: "click" },
        { input: { ...target, text: "Omar", why: "name him" }, tool: "type" },
        { input: { key: "Enter", why: "submit" }, tool: "press" },
        { input: { ...target, file: "logo.png", why: "add a logo" }, tool: "upload" },
        { input: { pixels: 400, why: "see more" }, tool: "scroll" },
        { input: { ms: 500, why: "let it load" }, tool: "wait" },
      ], EVERY_ACTION),
    ).resolves.toStrictEqual([
      { action: { kind: "click", target: { ...target, nth: 1 } }, by: BY, kind: "act", why: "pick the second" },
      { action: { kind: "type", target, text: "Omar" }, by: BY, kind: "act", why: "name him" },
      { action: { key: "Enter", kind: "press" }, by: BY, kind: "act", why: "submit" },
      { action: { file: "logo.png", kind: "upload", target }, by: BY, kind: "act", why: "add a logo" },
      { action: { kind: "scroll", pixels: 400 }, by: BY, kind: "act", why: "see more" },
      { action: { kind: "wait", ms: 500 }, by: BY, kind: "act", why: "let it load" },
    ]);
  }, 1000);
});

describe("writerDirector: numbers, blank reasons and tools not offered", () => {
  it("counts a control's number from 1, as the prompt shows it, so number 2 is the second", async () => {
    expect.assertions(2);
    const requests: Requests = [],
      edits = { ...ON_FORM, screen: { ...FORM, controls: [control("button", "Edit"), { ...control("button", "Edit", 1), nth: 1 }] } };
    await expect(
      decisionsFor([
        { input: { name: "Edit", nth: 1, role: "button", why: "edit the first" }, tool: "click" },
        { input: { name: "Edit", nth: 2, role: "button", why: "edit the second" }, tool: "click" },
      ], edits),
    ).resolves.toMatchObject([{ action: { target: { name: "Edit", role: "button" } } }, { action: { target: { name: "Edit", nth: 1, role: "button" } } }]);
    await decisionFor({ input: {}, tool: "done" }, edits, requests);
    expect(requests[0]?.prompt).toContain('- button "Edit" (number 2)');
  }, 1000);

  it("says stuck when a stuck call gives a blank reason, so the run isn't counted as reached", async () => {
    expect.assertions(1);
    await expect(decisionsFor([{ input: { reason: "" }, tool: "stuck" }, { input: { reason: "  " }, tool: "stuck" }])).resolves.toStrictEqual([
      { kind: "stuck", reason: "The writer stopped without saying why." },
      { kind: "stuck", reason: "The writer stopped without saying why." },
    ]);
  }, 1000);

  it("says stuck, naming the tool, when the writer calls a tool it wasn't offered", async () => {
    expect.assertions(1);
    await expect(decisionFor({ input: { pixels: 400, why: "see more" }, tool: "scroll" }, { ...ON_FORM, actions: ["click", "type"] })).resolves.toStrictEqual({
      kind: "stuck",
      reason: 'The writer called "scroll", which isn\'t one of the tools offered (click, type, done, stuck).',
    });
  }, 1000);

});

describe("writerDirector: done, stuck and bad calls", () => {
  it("carries done's evidence and stuck's reason, and fills in a missing why", async () => {
    expect.assertions(1);
    await expect(
      decisionsFor([
        { input: { evidence: "Omar is listed" }, tool: "done" },
        { input: { reason: "There is no Save button" }, tool: "stuck" },
        { input: {}, tool: "stuck" },
        { input: { name: "Save", role: "button" }, tool: "click" },
      ]),
    ).resolves.toStrictEqual([
      { evidence: "Omar is listed", kind: "done" },
      { kind: "stuck", reason: "There is no Save button" },
      { kind: "stuck", reason: "The writer stopped without saying why." },
      { action: { kind: "click", target: { name: "Save", role: "button" } }, by: BY, kind: "act", why: 'click button "Save"' },
    ]);
  }, 1000);

  it("says stuck, naming the tool, when a call doesn't make an action", async () => {
    expect.assertions(1);
    await expect(
      decisionsFor([
        { input: { name: "Name", role: "textbox" }, tool: "type" },
        { input: { url: "/customers/new" }, tool: "navigate" },
        { input: {}, tool: "constructor" },
      ]),
    ).resolves.toStrictEqual([
      { kind: "stuck", reason: 'The writer called "type" with input it doesn\'t take: {"name":"Name","role":"textbox"}' },
      { kind: "stuck", reason: 'The writer called "navigate", which isn\'t one of the tools offered (click, type, scroll, done, stuck).' },
      { kind: "stuck", reason: 'The writer called "constructor", which isn\'t one of the tools offered (click, type, scroll, done, stuck).' },
    ]);
  }, 1000);
});
