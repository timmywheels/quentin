import { captionClear, filmed } from "#passes/look-fixture";
import { describe, expect, it } from "vitest";
import { checkComposition } from "#formats/validate";
import { timeline } from "#formats/examples/add-customer";
import { vertical } from "#presets/vertical";

describe(vertical, () => {
  it("runs narrate, voice, cut, cursor, camera and highlight on a 1080×1920 canvas", async () => {
    expect.assertions(2);
    const preset = vertical(),
      { canvas } = await filmed(preset);
    expect(preset.passes.map((pass) => pass.name)).toStrictEqual(["narrate", "voice", "cut", "cursor", "camera", "highlight"]);
    expect([canvas.width, canvas.height]).toStrictEqual([1080, 1920]);
  }, 5000);

  it("films the footage at the top and the captions below it", async () => {
    expect.assertions(3);
    const made = await filmed(vertical()),
      footageBottom = made.footage.rect.top + made.footage.rect.height;
    expect(checkComposition(made)).toStrictEqual([]);
    expect(footageBottom).toBeLessThanOrEqual(1260);
    expect(made.styles.caption?.box?.top).toBeGreaterThanOrEqual(footageBottom);
  }, 5000);

  it("puts a browser recording against the top of the canvas, not centred in its frame", async () => {
    expect.assertions(1);
    const made = await filmed(vertical());
    expect(made.footage.rect).toStrictEqual({ height: 675, left: 0, top: 0, width: 1080 });
  }, 5000);

  it("never puts a caption over the footage, whether the app was a browser or a phone", async () => {
    expect.assertions(1);
    const browser = await filmed(vertical()),
      phone = await filmed(vertical(), { ...timeline, surface: { kind: "phone", viewport: { height: 874, width: 402 } } });
    expect([captionClear(browser), captionClear(phone)]).toStrictEqual([true, true]);
  }, 5000);
});
