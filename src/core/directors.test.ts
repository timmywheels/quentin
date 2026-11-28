import type { Action, Screen, Timeline } from "#formats/timeline";
import { control, eventOf, fakeJudge, fakeSurface, turnWith } from "#core/run-fixture";
import { describe, expect, it } from "vitest";
import { judgeDirector, noModel, replayDirector, writerDirector } from "#core/directors";
import type { Turn } from "#contracts/plugins";
import { judgeDirector as judgeDirectorItself } from "#core/judge-director";
import { record } from "#core/record";
import { tempStore } from "#core/temp.fixture";
import { writerDirector as writerDirectorItself } from "#core/writer-director";

const ADD: Action = { kind: "click", target: { name: "Add customer", role: "button" } },
  ENTER: Action = { key: "Enter", kind: "press" },
  LIST: Screen = { controls: [control("button", "Add customer")], screenshot: { path: "s1.png", sha256: "0" }, text: "", where: "/customers" },
  FORM: Screen = { controls: [control("textbox", "Name"), control("button", "Save", 1)], screenshot: { path: "s2.png", sha256: "0" }, text: "a form", where: "/customers/new" },
  NAME: Action = { kind: "type", target: { name: "Name", role: "textbox" }, text: "Omar" },
  POINT_AT_ADD: Action = { kind: "click", target: { point: { left: 20, top: 20 } } },
  REPLAY = { kind: "replay" } as const,
  SAVE: Action = { kind: "click", target: { name: "Save", role: "button" } },
  SCRIPT = { kind: "script" } as const,
  customers = (performed: readonly Action[]): { controls: Screen["controls"]; where: string } => {
    if (performed.includes(ADD)) {
      return FORM;
    }
    return LIST;
  },
  /**
   * The customer screens: the list, then the form once Add is clicked.
   * @param {Action[]} performed - What has been done.
   * @returns {{ controls: Screen["controls"]; where: string }} The screen.
   */
  /**
   * Who decided each action, its line and what it was for.
   * @param {Timeline} timeline - A recorded timeline.
   * @returns {(string | null)[][]} One row per action.
   */
  played = (timeline: Timeline): (string | null)[][] =>
    timeline.events.flatMap((event) => {
      if (event.kind !== "action") {
        return [];
      }
      return [[event.by.kind, event.say ?? null, event.why]];
    }),
  saved: Timeline = {
    end: 1500,
    events: [
      { kind: "open", start: 0, url: "/customers" },
      eventOf(ADD, { by: SCRIPT, id: "a1" }),
      eventOf(NAME, { before: "s2", id: "a2", say: "Name him." }),
      eventOf(ENTER, { before: "s2", error: "Nothing focused", id: "a3", ok: false }),
      eventOf(SAVE, { before: "s2", id: "a4", why: "save him" }),
    ],
    goal: "Add Omar",
    id: "add-customer",
    outcome: "Omar is listed",
    recordedAt: "2026-10-20T09:00:00.000Z",
    result: { reached: true },
    screens: { s1: LIST, s2: FORM },
    surface: { kind: "fake", viewport: { height: 800, width: 1200 } },
    version: 1,
  },
  /**
   * A turn on a screen, after these actions.
   * @param {Screen} screen - The screen now.
   * @param {Action[]} replayed - What the replay has done so far.
   * @returns {Turn} The turn.
   */
  turnOn = (screen: Screen, replayed: Action[] = []): Turn => turnWith({ history: replayed.map((action) => eventOf(action, { by: REPLAY })), screen }),
  /**
   * A turn replaying `saved`, after its scripted first step and these replayed actions.
   * @param {Screen} screen - The screen now.
   * @param {Action[]} replayed - What the replay has done since the scripted step.
   * @returns {Turn} The turn.
   */
  afterAdd = (screen: Screen, replayed: Action[] = []): Turn => {
    const turn = turnOn(screen, replayed);
    return { ...turn, history: [eventOf(ADD, { by: SCRIPT }), ...turn.history] };
  };

describe("replayDirector: playing back", () => {
  it("plays the actions a director chose, in order, skipping scripted and failed ones, with their lines", { timeout: 5000 }, async () => {
    expect.assertions(2);
    const fake = fakeSurface({ shows: customers }),
      logged: string[] = [],
      scenario = { goal: "Add Omar", id: "add-customer", outcome: "Omar is listed", start: "/customers", steps: [{ do: ADD, why: "open" }, { goal: "Add Omar", outcome: "Omar is listed" }], surface: "fake", title: "Add" },
      timeline = await record({ director: replayDirector(saved), log: (message) => { logged.push(message); }, recordedAt: saved.recordedAt, scenario, store: await tempStore(), surface: fake.surface });
    expect(fake.performed).toStrictEqual([ADD, NAME, SAVE]);
    expect(played(timeline)).toStrictEqual([
      ["script", null, "open"],
      ["replay", "Name him.", "a reason"],
      ["replay", null, "save him"],
    ]);
  });

  it("says done once every recorded action is played", { timeout: 1000 }, async () => {
    expect.assertions(1);
    await expect(replayDirector(saved).decide(afterAdd(FORM, [NAME, SAVE]))).resolves.toStrictEqual({ evidence: 'Played back the recorded actions of "add-customer".', kind: "done" });
  });

  it("ends a goal step where a scripted step came next, and picks up after it", { timeout: 1000 }, async () => {
    expect.assertions(2);
    const split: Timeline = { ...saved, events: [eventOf(NAME, { before: "s2" }), eventOf(ADD, { by: SCRIPT, id: "a2" }), eventOf(SAVE, { before: "s2", id: "a3" })] },
      afterScript = turnWith({ history: [eventOf(NAME, { by: REPLAY }), eventOf(ADD, { by: SCRIPT })], screen: FORM });
    await expect(replayDirector(split).decide(turnOn(FORM, [NAME]))).resolves.toHaveProperty("kind", "done");
    await expect(replayDirector(split).decide(afterScript)).resolves.toHaveProperty("action", SAVE);
  });
});

describe("replayDirector: goal steps around scripted steps", () => {
  it("plays nothing in a goal step that took no actions, so a scripted step after it comes first", { timeout: 5000 }, async () => {
    expect.assertions(2);
    const fake = fakeSurface({ shows: customers }),
      logged: string[] = [],
      // The first goal step found its outcome on screen at once: done, with no actions.
      recorded: Timeline = { ...saved, events: [eventOf(ADD, { by: SCRIPT, id: "a1" }), eventOf(NAME, { before: "s2", id: "a2" }), eventOf(SAVE, { before: "s2", id: "a3" })] },
      steps = [{ goal: "See the list", outcome: "The list is open" }, { do: ADD, why: "open" }, { goal: "Add Omar", outcome: "Omar is listed" }],
      scenario = { goal: "Add Omar", id: "add-customer", outcome: "Omar is listed", start: "/customers", steps, surface: "fake", title: "Add" },
      timeline = await record({ director: replayDirector(recorded), log: (message) => { logged.push(message); }, recordedAt: saved.recordedAt, scenario, store: await tempStore(), surface: fake.surface });
    expect(fake.performed).toStrictEqual([ADD, NAME, SAVE]);
    expect(timeline.result).toStrictEqual({ reached: true });
  });
});

describe("replayDirector: targets given by position", () => {
  const SAVE_THEN: Screen = { ...LIST, controls: [control("button", "Save")] },
    TAP: Action = { kind: "click", target: { point: { left: 20, top: 20 } } },
    tapped: Timeline = { ...saved, events: [eventOf(TAP)], screens: { s1: SAVE_THEN } };

  it("aims at the control that was under the point, where it is now, never at what sits there now", { timeout: 1000 }, async () => {
    expect.hasAssertions();
    const moved: Screen = { ...LIST, controls: [control("button", "Delete"), control("button", "Save", 2)] },
      gone: Screen = { ...LIST, controls: [control("button", "Delete")] };
    await expect(replayDirector(tapped).decide(turnOn(SAVE_THEN))).resolves.toHaveProperty("action", TAP);
    await expect(replayDirector(tapped).decide(turnOn(moved))).resolves.toHaveProperty("action", { kind: "click", target: { point: { left: 100, top: 100 } } });
    await expect(replayDirector(tapped).decide(turnOn(gone))).resolves.toHaveProperty("kind", "stuck");
  });
});

describe("replayDirector: this run's values", () => {
  const OPEN_OMAR: Action = { kind: "click", target: { name: "Omar Smith", role: "row" } },
    ROWS: Screen = { ...LIST, controls: [control("row", "Erin Smith")] },
    typed: Timeline = {
      ...saved,
      events: [eventOf(NAME, { before: "s2", id: "a1" }), eventOf(OPEN_OMAR, { before: "s1", id: "a2" })],
      screens: { s1: { ...LIST, controls: [control("row", "Omar Smith")] }, s2: FORM },
      values: { city: "Leeds", name: "Omar" },
    };

  it("types the value this run made where the recorded run typed its own, and finds targets named by it", { timeout: 1000 }, async () => {
    expect.assertions(2);
    const values = { city: "York", name: "Erin" };
    await expect(replayDirector(typed).decide({ ...turnOn(FORM), values })).resolves.toHaveProperty("action", { ...NAME, text: "Erin" });
    await expect(replayDirector(typed).decide({ ...turnOn(ROWS, [NAME]), values })).resolves.toHaveProperty("action", { kind: "click", target: { name: "Erin Smith", role: "row" } });
  });

  it("waits for a control named by this run's value, though it isn't on screen yet", { timeout: 1000 }, async () => {
    expect.assertions(1);
    const waited: Timeline = { ...typed, events: [eventOf({ kind: "wait", ms: 5000, until: { name: "Omar Smith", role: "row" } }, { id: "a1" })] };
    await expect(replayDirector(waited).decide({ ...turnOn(FORM), values: { city: "York", name: "Erin" } })).resolves.toHaveProperty("action", {
      kind: "wait",
      ms: 5000,
      until: { name: "Erin Smith", role: "row" },
    });
  });
});

describe("replayDirector: when the app changed", () => {
  it("says stuck when a target is no longer on screen by role and name", { timeout: 1000 }, async () => {
    expect.assertions(1);
    await expect(replayDirector(saved).decide(afterAdd(LIST))).resolves.toStrictEqual({
      kind: "stuck",
      reason: 'The app changed: can\'t type "Omar" into textbox "Name" at /customers. Record "add-customer" again to drive it afresh.',
    });
  });

  it("names a target recorded by position by the control that was under it", { timeout: 1000 }, async () => {
    expect.assertions(2);
    const byPoint: Timeline = { ...saved, events: [eventOf(POINT_AT_ADD)] };
    await expect(replayDirector(byPoint).decide(turnOn(LIST))).resolves.toHaveProperty("action", POINT_AT_ADD);
    await expect(replayDirector(byPoint).decide(turnOn(FORM))).resolves.toHaveProperty("kind", "stuck");
  });

  it("with a judge, asks whether the action can still be done, and keeps its judgment", { timeout: 1000 }, async () => {
    expect.assertions(2);
    const yes = fakeJudge(() => ({ here: { probability: 0.8, value: true } })),
      no = fakeJudge(() => ({ here: { probability: 0.9, value: false } }));
    // The list has no "Name" field: the judge's answer decides, not the exact role and name.
    await expect(replayDirector(saved, { judge: yes }).decide(afterAdd(LIST))).resolves.toMatchObject({
      action: NAME,
      judgment: { answer: true, model: "fake-judge", probability: 0.8, question: 'Can someone type "Omar" into textbox "Name" on this screen?' },
    });
    await expect(replayDirector(saved, { judge: no }).decide(afterAdd(FORM))).resolves.toHaveProperty("kind", "stuck");
  });

  it("plays an action with no target without asking the judge", { timeout: 1000 }, async () => {
    expect.assertions(2);
    const pressing: Timeline = { ...saved, events: [eventOf(ENTER)] },
      shown: Parameters<typeof fakeJudge>[1] = [];
    await expect(replayDirector(pressing, { judge: fakeJudge(() => ({}), shown) }).decide(turnOn(FORM))).resolves.toStrictEqual({ action: ENTER, by: REPLAY, kind: "act", why: "a reason" });
    expect(shown).toStrictEqual([]);
  });
});

describe("noModel and the director exports", () => {
  it("says stuck, naming the setting a goal step needs", { timeout: 1000 }, async () => {
    expect.assertions(1);
    await expect(noModel().decide(turnWith())).resolves.toStrictEqual({
      kind: "stuck",
      reason: "This scenario has a goal step, which needs a model: set director in quentin.config.ts.",
    });
  });

  it("exports every director from one module", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect([judgeDirector, writerDirector]).toStrictEqual([judgeDirectorItself, writerDirectorItself]);
  });
});
