import { blockOf, pickFrame } from "#adapters/browser-frames";
import { describe, expect, it } from "vitest";
import { snapshotControls } from "#adapters/browser-snapshot";

describe(pickFrame, () => {
  it("finds a match in the page before the frames", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(pickFrame([1, 1], 0)).toStrictEqual({ frame: 0, nth: 0 });
  });

  it("counts on into the next frame once the page's matches are used up", { timeout: 1000 }, () => {
    expect.assertions(2);
    expect([pickFrame([1, 2], 1), pickFrame([1, 2], 2)]).toStrictEqual([
      { frame: 1, nth: 0 },
      { frame: 1, nth: 1 },
    ]);
    expect(pickFrame([0, 0, 1], 0)).toStrictEqual({ frame: 2, nth: 0 });
  });

  it("finds nothing when there are fewer matches than asked for", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect([pickFrame([1, 1], 2), pickFrame([0], 0), pickFrame([], 0)]).toStrictEqual([null, null, null]);
  });
});

describe(blockOf, () => {
  it("shows a frame's controls under its address, without the query", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(blockOf("https://js.example.com/inner?token=secret#frag", '- textbox "Card number"\n- button "Pay"')).toBe(
      '- frame "https://js.example.com/inner":\n  - textbox "Card number"\n  - button "Pay"',
    );
  });

  it("numbers a frame's controls after the page's own, the way a target counts them", { timeout: 1000 }, () => {
    expect.assertions(1);
    const text = ['- button "Pay"', blockOf("https://js.example.com/inner", '- button "Pay"\n- textbox "Card number"')].join("\n");
    expect(snapshotControls(text).map(({ name, nth, role }) => `${role} ${name} ${String(nth)}`)).toStrictEqual(["button Pay 0", "button Pay 1", "textbox Card number 0"]);
  });
});
