import { describe, expect, it } from "vitest";
import { inputIndex, inputs, overlaysOf } from "#renderers/inputs";
import type { AssetRef } from "#formats/timeline";
import type { Composition } from "#formats/composition";
import type { Plan } from "#renderers/types";
import { composition as example } from "#formats/examples/add-customer";

const logo: AssetRef = { path: "brand/logo.png", sha256: "0".repeat(64) },
  mask: AssetRef = { path: "stage/mask.png", sha256: "0".repeat(64) },
  backdrop: AssetRef = { path: "window/backdrop.png", sha256: "0".repeat(64) },
  /**
   * A render of a composition, with the store at /store and the work files in /work.
   * @param {Composition} composition - The composition.
   * @param {Plan["format"]} format - The output format.
   * @returns {Plan} The plan.
   */
  plan = (composition: Composition, format: Plan["format"]): Plan => ({ composition, format, path: (asset) => `/store/${asset.path}`, work: "/work" }),
  staged: Composition = {
    ...example,
    backdrop,
    footage: { ...example.footage, mask },
    overlays: [...example.overlays, { asset: logo, at: 0, duration: 7525, kind: "image", rect: { height: 64, left: 40, top: 40, width: 160 } }],
  };

describe(inputs, () => {
  it("lists the footage, backdrop, mask, highlights, cursors, images, sounds and chapters, in that order", { timeout: 1000 }, () => {
    expect.assertions(2);
    const list = inputs(plan(staged, "mp4"));
    expect(list.map((input) => input.role)).toStrictEqual(["footage", "backdrop", "mask", "highlight0", "cursor", "pressed", "image0", "audio0", "audio1", "audio2", "audio3", "audio4", "chapters"]);
    expect(list.map((input) => input.args.join(" "))).toStrictEqual([
      "-i /store/add-customer/footage.mp4",
      "-i /store/window/backdrop.png",
      "-i /store/stage/mask.png",
      "-i /work/highlight-0.png",
      "-i /work/cursor.png",
      "-i /work/cursor-pressed.png",
      "-i /store/brand/logo.png",
      "-i /store/add-customer/voice/0.mp3",
      "-i /store/add-customer/voice/1.mp3",
      "-i /store/add-customer/voice/2.mp3",
      "-i /store/add-customer/voice/3.mp3",
      "-i /store/add-customer/voice/4.mp3",
      "-f ffmetadata -i /work/chapters.txt",
    ]);
  });

  it("leaves out sounds and chapters for a GIF, and what a composition doesn't use", { timeout: 1000 }, () => {
    expect.assertions(2);
    expect(inputs(plan(staged, "gif")).map((input) => input.role)).toStrictEqual(["footage", "backdrop", "mask", "highlight0", "cursor", "pressed", "image0"]);
    expect(inputs(plan({ ...example, audio: [], chapters: [], cursor: [], overlays: [] }, "webm")).map((input) => input.role)).toStrictEqual(["footage"]);
  });
});

describe(inputIndex, () => {
  it("finds an input by its role, and names one that isn't there", { timeout: 1000 }, () => {
    expect.assertions(2);
    const list = inputs(plan(staged, "mp4"));
    expect(inputIndex(list, "image0")).toBe(6);
    expect(() => inputIndex(list, "image1")).toThrow("The render has no image1 input.");
  });
});

describe(overlaysOf, () => {
  it("picks the overlays of one kind, in order", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(overlaysOf(staged, "image").map((overlay) => overlay.asset.path)).toStrictEqual(["brand/logo.png"]);
  });
});
