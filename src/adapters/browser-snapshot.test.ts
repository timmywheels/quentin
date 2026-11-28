import { describe, expect, it } from "vitest";
import { focusedControl, snapshotControls } from "#adapters/browser-snapshot";

/* Written by Playwright 1.58's ariaSnapshot() for a page of awkward controls, kept verbatim. */
const SNAPSHOT = String.raw`- heading "Customers" [level=1]
- button "Add customer"
- button "Say \"hi\""
- 'button "Note: this"'
- button "back\\slash"
- button "Off" [disabled]
- button
- button "x":
  - img
- text: Name
- textbox "Name": Omar
- checkbox "Agree" [checked]
- link "Reset":
  - /url: /x
- link "Reset":
  - /url: /y
- navigation:
  - list:
    - listitem:
      - 'link "Deep #1"':
        - /url: "#"
- combobox "Pick":
  - option "One" [selected]
  - 'option "Two: 2"'
- tab "Tab A" [selected]
- searchbox "Find"
- spinbutton "Qty": "3"
- 'button "It''s: here"'
- 'button "a\\\"b: c"'
- table "Customers":
  - rowgroup:
    - row "Name Phone":
      - columnheader "Name"
- status: Customer added`;

describe(snapshotControls, () => {
  it("finds every control by role and exact name, in reading order", () => {
    expect.assertions(1);
    expect(snapshotControls(SNAPSHOT).map((each) => `${each.role} ${each.name}`)).toStrictEqual([
      "button Add customer",
      'button Say "hi"',
      "button Note: this",
      String.raw`button back\slash`,
      "button Off",
      "button x",
      "textbox Name",
      "checkbox Agree",
      "link Reset",
      "link Reset",
      "link Deep #1",
      "combobox Pick",
      "option One",
      "option Two: 2",
      "tab Tab A",
      "searchbox Find",
      "spinbutton Qty",
      "button It's: here",
      String.raw`button a\"b: c`,
    ]);
  }, 1000);

  it("tells apart controls that share a role and name, and only those", () => {
    expect.assertions(3);
    const controls = snapshotControls(SNAPSHOT);
    expect(controls.filter((each) => each.name === "Reset").map((each) => each.nth)).toStrictEqual([0, 1]);
    expect(controls.find((each) => each.name === "Add customer")?.nth).toBe(0);
    expect(snapshotControls('- button "Save"\n- link "Save"\n- button "Save"').map((each) => each.nth)).toStrictEqual([0, 0, 1]);
  }, 1000);

  it("leaves out unnamed controls, text, headings, tables and statuses", () => {
    expect.assertions(1);
    expect(snapshotControls('- button\n- heading "Customers" [level=1]\n- text: Name\n- cell "Omar"\n- status: Customer added')).toStrictEqual([]);
  }, 1000);

  it("reads nothing from an empty page", () => {
    expect.assertions(1);
    expect(snapshotControls("")).toStrictEqual([]);
  }, 1000);
});

describe(focusedControl, () => {
  it("reads the focused element's role and name from its own snapshot, and nothing from text or an unnamed one", () => {
    expect.assertions(1);
    expect([
      focusedControl('- button "Delete customer"'),
      focusedControl('- textbox "Name": Omar'),
      focusedControl('- link "Reset":\n  - /url: /x'),
      focusedControl("- button"),
      focusedControl("- heading \"Customers\" [level=1]"),
      focusedControl(""),
    ]).toStrictEqual([{ name: "Delete customer", role: "button" }, { name: "Name", role: "textbox" }, { name: "Reset", role: "link" }, null, null, null]);
  }, 1000);
});
