import { control, eventOf, turnWith } from "#core/run-fixture";
import { controlAt, describeAction, matchedAction, onNeverList, refuseNeverListed, repeatsLastTwo, targetName, typedValues } from "#core/actions";
import { describe, expect, it } from "vitest";
import type { Action } from "#formats/timeline";

const ADD: Action = { kind: "click", target: { name: "Add customer", role: "button" } },
  CONTROLS = [control("button", "Add customer"), control("button", "Delete all", 1)];

describe(describeAction, () => {
  it("says every kind of action in plain words", { timeout: 1000 }, () => {
    expect.assertions(1);
    const actions: Action[] = [
      ADD,
      { kind: "type", target: { name: "Name", nth: 1, role: "textbox" }, text: "Omar" },
      { key: "Enter", kind: "press" },
      { kind: "scroll", pixels: -300 },
      { file: "logo.png", kind: "upload", target: { point: { left: 4, top: 8 } } },
      { kind: "wait", ms: 500 },
      { kind: "point", target: { name: "Leave out", role: "button" } },
      { kind: "wait", ms: 60_000, until: { name: "Accept all", role: "button" } },
    ];
    expect(actions.map((action) => describeAction(action))).toStrictEqual([
      'click button "Add customer"',
      'type "Omar" into textbox "Name" (number 2)',
      "press Enter",
      "scroll by -300 pixels",
      "upload logo.png to the point (4, 8)",
      "wait 500ms",
      'point at button "Leave out"',
      'wait up to 60000ms for button "Accept all"',
    ]);
  });
});

describe(repeatsLastTwo, () => {
  it("is true only when both of the last two actions were this one", { timeout: 1000 }, () => {
    expect.assertions(1);
    const scroll: Action = { kind: "scroll", pixels: 600 };
    expect([
      repeatsLastTwo([eventOf(scroll), eventOf(ADD), eventOf(ADD)], ADD),
      repeatsLastTwo([eventOf(ADD), eventOf(scroll)], ADD),
      repeatsLastTwo([eventOf(ADD)], ADD),
    ]).toStrictEqual([true, false, false]);
  });
});

describe("targets and the never-list", () => {
  it("names a target given by position by the control under it", { timeout: 1000 }, () => {
    expect.hasAssertions();
    expect(controlAt(CONTROLS, { left: 20, top: 60 })?.name).toBe("Delete all");
    expect(targetName({ kind: "click", target: { point: { left: 500, top: 500 } } }, CONTROLS)).toBeNull();
    expect(targetName({ kind: "wait", ms: 10 }, CONTROLS)).toBeNull();
  });

  it("matches the same name every time, even with a global pattern", { timeout: 1000 }, () => {
    expect.assertions(1);
    const never = [/delete/giu];
    expect([onNeverList("Delete all", never), onNeverList("Delete all", never), onNeverList("Add customer", never)]).toStrictEqual([true, true, false]);
  });

  it("refuses an action on a never-listed control, naming the never-list", { timeout: 1000 }, () => {
    expect.assertions(2);
    const turn = turnWith({ never: [/delete/iu], screen: { controls: CONTROLS, screenshot: { path: "s.png", sha256: "0" }, text: "", where: "/" } });
    expect(() => {
      refuseNeverListed({ kind: "click", target: { name: "Delete all", role: "button" } }, turn);
    }).toThrow('Refused: "Delete all" is on the scenario\'s never-list.');
    expect(() => {
      refuseNeverListed(ADD, turn);
    }).not.toThrow();
  });
});

describe("the never-list can't be got round", () => {
  const remove = { name: "Delete", nth: 0, rect: { height: 30, left: 300, top: 5, width: 80 }, role: "button" },
    row = { name: "Omar Smith", nth: 0, rect: { height: 40, left: 0, top: 0, width: 400 }, role: "listitem" },
    screen = { controls: [row, remove], screenshot: { path: "s.png", sha256: "0" }, text: "", where: "/customers" };

  it("takes the smallest control under a point, so a button inside a row is the one tapped", { timeout: 1000 }, () => {
    expect.assertions(2);
    const turn = turnWith({ never: [/delete/iu], screen });
    expect(controlAt(screen.controls, { left: 320, top: 20 })?.name).toBe("Delete");
    expect(() => {
      refuseNeverListed({ kind: "click", target: { point: { left: 320, top: 20 } } }, turn);
    }).toThrow('Refused: "Delete" is on the scenario\'s never-list.');
  });

  it("refuses a point inside a never-listed control even when a smaller control is on top", { timeout: 1000 }, () => {
    expect.assertions(1);
    const turn = turnWith({ never: [/omar/iu], screen });
    expect(() => {
      refuseNeverListed({ kind: "click", target: { point: { left: 320, top: 20 } } }, turn);
    }).toThrow('Refused: "Omar Smith" is on the scenario\'s never-list.');
  });

  it("refuses Enter or Space only while a never-listed control has focus", { timeout: 1000 }, () => {
    expect.hasAssertions();
    const focused = turnWith({ never: [/delete/iu], screen: { ...screen, focused: { name: "Delete", role: "button" } } }),
      elsewhere = turnWith({ never: [/delete/iu], screen: { ...screen, focused: { name: "Omar Smith", role: "row" } } }),
      unfocused = turnWith({ never: [/delete/iu], screen: { ...screen, focused: null } });
    expect(() => {
      refuseNeverListed({ key: "Enter", kind: "press" }, focused);
    }).toThrow('Refused: pressing Enter would press button "Delete", which has focus and is on the scenario\'s never-list.');
    expect(() => {
      refuseNeverListed({ key: "Shift+Space", kind: "press" }, focused);
    }).toThrow('Refused: pressing Shift+Space would press button "Delete"');
    expect(() => {
      refuseNeverListed({ key: "Tab", kind: "press" }, focused);
    }).not.toThrow();
    // A never-listed control on screen without focus no longer blocks Enter: submitting a form is fine.
    expect(() => {
      refuseNeverListed({ key: "Enter", kind: "press" }, elsewhere);
    }).not.toThrow();
    expect(() => {
      refuseNeverListed({ key: "Enter", kind: "press" }, unfocused);
    }).not.toThrow();
  });
});

describe(matchedAction, () => {
  const LISTED = [control("button", "Export 24 rows"), control("button", "Keep all 2 suggested matches", 1), control("button", "Export 24 rows", 2)];

  it("names a pattern's control as the screen does, counting its nth among the matches", { timeout: 1000 }, () => {
    expect.hasAssertions();
    expect(matchedAction({ kind: "click", target: { name: /^Export \d+ rows$/u, role: "button" } }, LISTED)).toStrictEqual({ kind: "click", target: { name: "Export 24 rows", role: "button" } });
    expect(matchedAction({ kind: "point", target: { name: /^Keep all/u, role: "button" } }, LISTED)).toStrictEqual({ kind: "point", target: { name: "Keep all 2 suggested matches", role: "button" } });
    expect(matchedAction({ kind: "type", target: { name: /rows$/u, nth: 1, role: "button" }, text: "x" }, [...LISTED.slice(0, 2), { ...control("button", "Export 24 rows", 2), nth: 1 }])).toStrictEqual({
      kind: "type",
      target: { name: "Export 24 rows", nth: 1, role: "button" },
      text: "x",
    });
  });

  it("keeps an action with no pattern as the very same action, and names a pattern nothing matched by its source", { timeout: 1000 }, () => {
    expect.assertions(2);
    expect(matchedAction(ADD, LISTED)).toBe(ADD);
    expect(matchedAction({ kind: "click", target: { name: /^Undo$/u, role: "button" } }, LISTED)).toStrictEqual({ kind: "click", target: { name: "/^Undo$/u", role: "button" } });
  });
});

describe(typedValues, () => {
  const FIELD = { name: "Phone", role: "textbox" };

  it("types the values this run made where a step names them", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(typedValues({ kind: "type", target: FIELD, text: "{{phone}} ext {{ext}}" }, { ext: "2", phone: "4015550142" })).toStrictEqual({ kind: "type", target: FIELD, text: "4015550142 ext 2" });
  });

  it("leaves any name it has no value for, and every other action, as it was", { timeout: 1000 }, () => {
    expect.hasAssertions();
    const click = { kind: "click", target: FIELD } as const,
      typing = { kind: "type", target: FIELD, text: "{{password}} or {{toString}}" } as const;
    expect(typedValues(typing, { phone: "4015550142" })).toBe(typing);
    expect(typedValues(click, { phone: "4015550142" })).toBe(click);
    expect(typedValues({ kind: "type", target: FIELD, text: "Priya" }, {})).toStrictEqual({ kind: "type", target: FIELD, text: "Priya" });
  });
});
