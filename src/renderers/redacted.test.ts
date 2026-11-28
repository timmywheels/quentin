import { cutBuild, runPass } from "#passes/look-fixture";
import { describe, expect, it } from "vitest";
import { hiddenRects, redactedShot } from "#renderers/redacted";
import { phoneBlurred, renderGuide } from "#renderers/shots.fixture";
import { decodePng } from "#renderers/png-read";
import { encodePng } from "#core/png";
import { redact } from "#passes/redact";

/** The Phone field on the canvas (672, 360, 576×53) back in the viewport's pixels, at 1.2× from left 96. */
const PHONE = { height: 53 / 1.2, left: 576 / 1.2, top: 360 / 1.2, width: 576 / 1.2 };

describe(hiddenRects, () => {
  it("gives a screen none of the next screen's blurs, which come up as its action starts", () => {
    expect.assertions(1);
    // The second action, on "form", starts at 2100 on the film and brings "named", whose blur starts then.
    const hidden = hiddenRects(phoneBlurred(2100, 5000));
    expect(Object.fromEntries(hidden)).toStrictEqual({ filled: [PHONE], form: [], list: [], named: [PHONE] });
  }, 1000);

  it("gives each screen the blurs on the film just before its action starts, in viewport pixels", () => {
    expect.assertions(2);
    const hidden = hiddenRects(phoneBlurred(3200, 4325));
    expect(Object.fromEntries(hidden)).toStrictEqual({ filled: [PHONE], form: [], list: [], named: [PHONE] });
    expect(hiddenRects({ timeline: cutBuild.timeline }).size).toBe(0);
  }, 1000);
});

describe(redactedShot, () => {
  it("leaves a screenshot with nothing to hide as it is, whatever it is", async () => {
    expect.assertions(1);
    const bytes = new TextEncoder().encode("a screenshot");
    await expect(redactedShot(bytes, [], { height: 900, width: 1440 })).resolves.toBe(bytes);
  }, 1000);

  it("averages a rect in blocks the device's pixel ratio larger, cut to the image", async () => {
    expect.assertions(2);
    // A 2×-scale 8×4 screenshot of a 4×2 viewport: 16 viewport pixels are 32 here, so the rect is one block.
    const pixels = Uint8Array.from({ length: 8 * 4 * 4 }, (_byte, index) => index),
      shot = await redactedShot(await encodePng({ format: "rgba", height: 4, pixels, width: 8 }), [{ height: 1, left: 2, top: 1, width: 5 }], { height: 2, width: 4 }),
      image = await decodePng(shot),
      row = (top: number): number[] => [...image.pixels.subarray(top * 32, top * 32 + 32)];
    expect(row(0)).toStrictEqual([...pixels.subarray(0, 32)]);
    // Columns 4 to 7 of rows 2 and 3 average to one colour; columns 0 to 3 are as they were.
    expect(row(2).slice(16)).toStrictEqual([102, 103, 104, 105, 102, 103, 104, 105, 102, 103, 104, 105, 102, 103, 104, 105]);
  }, 5000);
});

describe("the guide after the redact pass", () => {
  it("blurs a phone number typed on a screen, there and on the screens after", async () => {
    expect.assertions(2);
    const rendered = await renderGuide(await runPass(redact({ match: [/555/u] })));
    await expect(rendered.untouched(["list"])).resolves.toStrictEqual([true]);
    await expect(Promise.all([rendered.changed("named"), rendered.changed("filled")])).resolves.toStrictEqual([
      { inside: true, outside: 0 },
      { inside: true, outside: 0 },
    ]);
  }, 20_000);
});
