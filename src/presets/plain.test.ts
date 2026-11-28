import { captionClear, filmed } from "#passes/look-fixture";
import { describe, expect, it } from "vitest";
import { checkComposition } from "#formats/validate";
import { plain } from "#presets/plain";
import { timeline } from "#formats/examples/add-customer";

describe(plain, () => {
  it("runs narrate, voice, cut, cursor, camera and highlight, in that order, on 1920×1080", { timeout: 5000 }, async () => {
    expect.assertions(2);
    const preset = plain(),
      { canvas } = await filmed(preset);
    expect(preset.passes.map((pass) => pass.name)).toStrictEqual(["narrate", "voice", "cut", "cursor", "camera", "highlight"]);
    expect(canvas).toStrictEqual({ background: "#F4F4F2", fps: 30, height: 1080, width: 1920 });
  });

  it("films the example above a 150px caption band, with the cursor, a camera and highlights", { timeout: 5000 }, async () => {
    expect.hasAssertions();
    const made = await filmed(plain());
    expect(checkComposition(made)).toStrictEqual([]);
    expect(made.footage.rect).toStrictEqual({ height: 930, left: 216, top: 0, width: 1488 });
    expect(made.overlays.map((overlay) => overlay.kind)).toStrictEqual(["camera", "highlight", "highlight"]);
    expect(made.cursor.length).toBeGreaterThan(1);
  });

  it("puts the captions in the band, white on dark, large enough to read on a phone, never over the app", { timeout: 5000 }, async () => {
    expect.assertions(2);
    const made = await filmed(plain());
    expect(made.styles.caption).toStrictEqual({ background: "#141414", box: { height: 150, left: 0, top: 930, width: 1920 }, color: "#FFFFFF", font: "Inter", size: 46 });
    expect([captionClear(made)]).toStrictEqual([true]);
  });

  it("keeps a phone's footage clear of the band too", { timeout: 5000 }, async () => {
    expect.assertions(1);
    const made = await filmed(plain(), { ...timeline, surface: { kind: "phone", viewport: { height: 874, width: 402 } } });
    expect([captionClear(made)]).toStrictEqual([true]);
  });

  it("puts the footage in a browser window when asked, framing it last", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(plain({ window: {} }).passes.map((pass) => pass.name)).toStrictEqual(["narrate", "voice", "cut", "cursor", "camera", "highlight", "window"]);
  });

  it("takes changes to the caption's look, and can take its box away", { timeout: 5000 }, async () => {
    expect.assertions(2);
    const [heavier, bare] = await Promise.all([filmed(plain({ caption: { font: "Inter SemiBold", size: 52 } })), filmed(plain({ caption: { background: null, color: "#000000" } }))]);
    expect(heavier.styles.caption).toStrictEqual({ background: "#141414", box: { height: 150, left: 0, top: 930, width: 1920 }, color: "#FFFFFF", font: "Inter SemiBold", size: 52 });
    expect(bare.styles.caption).toStrictEqual({ box: { height: 150, left: 0, top: 930, width: 1920 }, color: "#000000", font: "Inter", size: 46 });
  });

  it("sizes the band and the caption to the canvas it is given", { timeout: 5000 }, async () => {
    expect.assertions(1);
    const { styles } = await filmed(plain({ canvas: { fps: 30, height: 720, width: 1280 } }));
    expect([styles.caption?.box, styles.caption?.size]).toStrictEqual([{ height: 100, left: 0, top: 620, width: 1280 }, 31]);
  });
});

describe("plain's header and end card", () => {
  it("ends with a card when asked, after the window, on the window's background", { timeout: 1000 }, () => {
    expect.assertions(2);
    const preset = plain({ outro: { lines: ["Try it free"] }, window: { background: "#C7D2FE" } });
    expect(preset.passes.map((pass) => pass.name).slice(-2)).toStrictEqual(["window", "outro"]);
    expect(preset.passes.at(-1)?.settings).toStrictEqual({ background: "#C7D2FE", lines: ["Try it free"] });
  });

  it("sets the header's title and the end card's lines in the caption's font: its colour on the canvas, dark when the caption has a box", { timeout: 5000 }, async () => {
    expect.assertions(2);
    const [branded, standard] = await Promise.all([filmed(plain({ caption: { background: null, color: "#000000", font: "Inter SemiBold", size: 52 } })), filmed(plain())]);
    expect(branded.styles).toMatchObject({
      outro: { align: "center", color: "#000000", font: "Inter SemiBold", size: 52 },
      title: { align: "right", color: "#000000", font: "Inter SemiBold", size: 39 },
    });
    expect(standard.styles.title).toStrictEqual({ align: "right", color: "#141414", font: "Inter", size: 35 });
  });
});

describe("plain's marks", () => {
  it("shows clicks as ripples when asked, and keeps the camera at the zoom it is given", { timeout: 1000 }, () => {
    expect.assertions(2);
    const preset = plain({ clicks: "ripple", zoom: 1.25 });
    expect(preset.passes.map((pass) => pass.name)).toStrictEqual(["narrate", "voice", "cut", "cursor", "camera", "ripple"]);
    expect(preset.passes.find((pass) => pass.name === "camera")?.settings).toStrictEqual({ zoom: 1.25 });
  });

  it("leaves the camera out when zoom is off", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(plain({ zoom: false }).passes.map((pass) => pass.name)).toStrictEqual(["narrate", "voice", "cut", "cursor", "highlight"]);
  });
});
