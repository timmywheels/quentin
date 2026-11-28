import type { Action, ActionEvent } from "#formats/timeline";
import { actionFingerprint, actionFingerprints, actionsOf, isAction, isShown, readyAt, shownActions } from "#formats/events";
import { describe, expect, it } from "vitest";
import { timeline } from "#formats/examples/add-customer";

/** The example's run with a failed click and a wait added after its last action. */
const failed: ActionEvent = {
    action: { kind: "click", target: { name: "Close", role: "button" } },
    before: "filled",
    by: { kind: "judge", model: "jev" },
    end: 8000,
    error: "Nothing called Close is on screen.",
    id: "a5",
    kind: "action",
    ok: false,
    start: 7800,
    why: "close the form",
  },
  waited: ActionEvent = {
    action: { kind: "wait", ms: 500 },
    before: "filled",
    by: { kind: "judge", model: "jev" },
    end: 8600,
    id: "a6",
    kind: "action",
    ok: true,
    start: 8100,
    why: "let the list load",
  },
  longer = { ...timeline, events: [...timeline.events, failed, waited] };

describe(isAction, () => {
  it("tells actions from other events", () => {
    expect.assertions(1);
    expect(longer.events.map((event) => isAction(event))).toStrictEqual([false, true, true, true, true, true, true]);
  }, 1000);
});

describe(isShown, () => {
  it("leaves out failed actions and waits", () => {
    expect.assertions(1);
    expect(longer.events.map((event) => isShown(event))).toStrictEqual([false, true, true, true, true, false, false]);
  }, 1000);
});

describe(actionsOf, () => {
  it("gives every action in order, failed or not", () => {
    expect.assertions(1);
    expect(actionsOf(longer).map((event) => event.id)).toStrictEqual(["a1", "a2", "a3", "a4", "a5", "a6"]);
  }, 1000);
});

describe(shownActions, () => {
  it("gives the actions a viewer sees, in order", () => {
    expect.assertions(1);
    expect(shownActions(longer).map((event) => event.id)).toStrictEqual(["a1", "a2", "a3", "a4"]);
  }, 1000);
});

describe(actionFingerprint, () => {
  it("names what an action does and to what, never what it types", () => {
    expect.assertions(2);
    const actions: Action[] = [
        { kind: "type", target: { name: "Name", role: "textbox" }, text: "Omar" },
        { kind: "type", target: { name: "Name", nth: 0, role: "textbox" }, text: "Erin" },
        { kind: "click", target: { name: "Save", nth: 2, role: "button" } },
        { kind: "click", target: { point: { left: 4, top: 8 } } },
        { key: "Enter", kind: "press" },
        { kind: "scroll", pixels: 300 },
      ];
    expect(actions.map((action) => actionFingerprint(action))).toStrictEqual(['type textbox "Name"', 'type textbox "Name"', 'click button "Save" #2', "click (4, 8)", "press Enter", "scroll"]);
    expect([...actionFingerprints(timeline).values()]).toStrictEqual(['click button "Add customer"', 'type textbox "Name"', 'type textbox "Phone"', 'click button "Save"']);
  }, 1000);
});

describe(readyAt, () => {
  it("is when the open event says the first screen settled, and the footage's start when it doesn't say", () => {
    expect.assertions(2);
    const [, ...rest] = timeline.events;
    expect(readyAt({ ...timeline, events: [{ kind: "open", ready: 420, start: 0, url: "/customers" }, ...rest] })).toBe(420);
    expect(readyAt({ ...timeline, events: [{ kind: "open", start: 0, url: "/customers" }, ...rest] })).toBe(0);
  }, 1000);
});
