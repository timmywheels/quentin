import { captionClear, filmed } from "#passes/look-fixture";
import { describe, expect, it } from "vitest";
import { checkComposition } from "#formats/validate";
import { phoneStage } from "#presets/phone-stage";
import { timeline } from "#formats/examples/add-customer";

/* The example, as if filmed on an iPhone 17 Pro. */
const onPhone = { ...timeline, surface: { kind: "phone", viewport: { height: 874, width: 402 } } };

describe(phoneStage, () => {
  it("runs the plain passes without a pointer, then the stage and the phone around the screen, with a title and caption style", { timeout: 5000 }, async () => {
    expect.hasAssertions();
    const preset = phoneStage(),
      { styles } = await filmed(preset, onPhone);
    expect(preset.passes.map((pass) => pass.name)).toStrictEqual(["narrate", "voice", "cut", "camera", "highlight", "stage", "backdrop"]);
    expect(preset.passes.at(-1)?.settings).toStrictEqual({ background: "#F4F4F2", device: true });
    expect(Object.keys(styles)).toStrictEqual(["caption", "title"]);
  });

  it("leaves the phone out when asked, drawing no backdrop on a plain canvas", { timeout: 1000 }, () => {
    expect.assertions(2);
    expect(phoneStage({ device: false }).passes.map((pass) => pass.name)).toStrictEqual(["narrate", "voice", "cut", "camera", "highlight", "stage"]);
    expect(phoneStage({ background: "#E0E7FF", device: false }).passes.at(-1)?.settings).toStrictEqual({ background: "#E0E7FF" });
  });

  it("films the phone with room on its left, rounded, with the title and captions in the column beside it", { timeout: 5000 }, async () => {
    expect.hasAssertions();
    const made = await filmed(phoneStage({ title: "Add a customer" }), onPhone),
      { caption, title } = made.styles;
    expect(checkComposition(made)).toStrictEqual([]);
    expect(made.footage.rect).toStrictEqual({ height: 960, left: 240, top: 60, width: 442 });
    expect([made.footage.mask?.path, made.backdrop?.path.startsWith("backdrop/")]).toStrictEqual(["stage/mask-442x960.png", true]);
    expect(made.overlays.at(-1)).toStrictEqual({ at: 0, duration: made.duration, kind: "text", rect: title?.box, style: "title", text: "Add a customer" });
    // Both boxes start right of the phone, past a gutter.
    expect([caption?.box?.left, title?.box?.left].map((left) => Number(left) >= 240 + 442 + 64)).toStrictEqual([true, true]);
  });

  it("zooms only inside the phone's screen, leaving the title and captions beside it clear", { timeout: 5000 }, async () => {
    expect.assertions(2);
    const made = await filmed(phoneStage(), onPhone),
      screen = made.footage.rect;
    /*
     * The example's controls sit where a desktop page had them, mostly off a phone's screen,
     * so the camera can't zoom: it stays the whole screen, never the stage around it.
     */
    expect(made.overlays.filter((overlay) => overlay.kind === "camera")).toStrictEqual([
      // From the hold before a2, while its line is said, held on to a3 on the same screen; then a3, which nothing holds.
      { at: 3510, duration: 2670, kind: "camera", rect: screen },
      { at: 6180, duration: 750, kind: "camera", rect: screen },
    ]);
    expect([captionClear(made)]).toStrictEqual([true]);
  });
});

describe("phoneStage with a brand's look", () => {
  it("takes a brand's look: a backdrop, the caption's type for the title and the end card, ripples, no camera", { timeout: 5000 }, async () => {
    expect.hasAssertions();
    const preset = phoneStage({
      background: ["#E0E7FF", "#A5B4FC"],
      caption: { background: null, color: "#000000", font: "Inter SemiBold", size: 60 },
      clicks: "ripple",
      outro: { lines: ["example.com"] },
      typingRate: 3,
      zoom: false,
    }),
      { styles } = await filmed(preset, onPhone);
    expect(preset.passes.map((pass) => pass.name)).toStrictEqual(["narrate", "voice", "cut", "ripple", "stage", "backdrop", "outro"]);
    expect(preset.passes.find((pass) => pass.name === "cut")?.settings).toMatchObject({ typingRate: 3 });
    expect(styles.caption).toMatchObject({ color: "#000000", font: "Inter SemiBold", size: 60 });
    expect([styles.title, styles.outro].map((style) => [style?.font, style?.color])).toStrictEqual([
      ["Inter SemiBold", "#000000"],
      ["Inter SemiBold", "#000000"],
    ]);
  });
});
