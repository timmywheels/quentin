import type { Build, PassContext } from "#contracts/plugins";
import { cutBuild, cutFilm, onBench, overlaysOf } from "#passes/look-fixture";
import { describe, expect, it } from "vitest";
import type { Composition } from "#formats/composition";
import { encodePng } from "#core/png";
import { hashBytes } from "#core/hash";
import { inflate } from "node:zlib";
import { promisify } from "node:util";
import { stage } from "#passes/stage";
import { timeline } from "#formats/examples/add-customer";

/** What the stage pass made, with the logo it was given. */
interface Staged {
  logo: Composition["footage"]["asset"];
  made: Composition;
  /** The mask's rows, each led by its filter byte. */
  mask: { file: Uint8Array; rows: Uint8Array; width: number };
}

const TITLE_BOX = { height: 220, left: 720, top: 300, width: 1080 },
  expand = promisify(inflate),
  /* A phone's screen on the left third of the canvas, with the title beside it. */
  onStage: Build = {
    ...cutBuild,
    composition: {
      ...cutFilm,
      footage: { ...cutFilm.footage, rect: { height: 960, left: 99, top: 60, width: 442 } },
      styles: { ...cutFilm.styles, title: { box: TITLE_BOX, color: "#141414", font: "Inter", size: 72 } },
    },
  },
  /**
   * One pixel of the mask.
   * @param {Staged["mask"]} mask - The mask.
   * @param {number} left - The pixel's column.
   * @param {number} top - Its row.
   * @returns {number} Its value.
   */
  pixel = (mask: Staged["mask"], left: number, top: number): number => Number(mask.rows[top * (mask.width + 1) + 1 + left]),
  /**
   * Runs the stage pass with a 200×100 logo in the store.
   * @param {{ context: PassContext }} bench - The test's context.
   * @returns {Promise<Staged>} The logo, the composition and its mask.
   */
  staged = async ({ context }: { context: PassContext }): Promise<Staged> => {
    const logo = await context.store.put("brand/logo.png", await encodePng({ format: "rgba", height: 100, pixels: new Uint8Array(80_000), width: 200 })),
      built = await stage().run(onStage, { ...context, brand: { logo, name: "Example" } }),
      made = built.composition ?? cutFilm,
      file = await context.store.get(made.footage.mask ?? made.footage.asset),
      header = Buffer.from(file),
      rows = await expand(header.subarray(41, 41 + header.readUInt32BE(33)));
    return { logo, made, mask: { file, rows, width: header.readUInt32BE(16) } };
  };

describe(stage, () => {
  it("puts the logo above the scenario's title, keeping its shape, and the title beside the phone for the whole film", { timeout: 5000 }, async () => {
    expect.assertions(1);
    const { logo, made } = await onBench(staged);
    expect(made.overlays).toStrictEqual([
      { asset: logo, at: 0, duration: 7525, kind: "image", rect: { height: 80, left: 720, top: 184, width: 160 } },
      { at: 0, duration: 7525, kind: "text", rect: TITLE_BOX, style: "title", text: "Add a customer" },
    ]);
  });

  it("stores a mask the size of the screen, white inside rounded, antialiased corners", { timeout: 10_000 }, async () => {
    expect.hasAssertions();
    const { made, mask } = await onBench(staged),
      corner = pixel(mask, 15, 15);
    expect(made.footage.mask).toStrictEqual({ path: "stage/mask-442x960.png", sha256: hashBytes(mask.file) });
    expect([mask.width, mask.rows.length]).toStrictEqual([442, 443 * 960]);
    expect([pixel(mask, 0, 0), pixel(mask, 221, 480), pixel(mask, 0, 480), pixel(mask, 441, 959)]).toStrictEqual([0, 255, 255, 0]);
    // On the curve itself, part covered.
    expect(corner).toBeGreaterThan(0);
    expect(corner).toBeLessThan(255);
  });

  it("uses the title it is given, and says so when the brand has no logo", { timeout: 5000 }, async () => {
    expect.assertions(2);
    const logged = await onBench(async (bench) => {
      await expect(stage({ title: "Adding customers" }).run(onStage, bench.context)).resolves.toHaveProperty("composition.overlays", [
        { at: 0, duration: 7525, kind: "text", rect: TITLE_BOX, style: "title", text: "Adding customers" },
      ]);
      return bench.logged;
    });
    expect(logged).toStrictEqual(["stage: Example has no logo, so the stage shows the title alone."]);
  });

  it("needs a title style that says where the title goes", { timeout: 5000 }, async () => {
    expect.assertions(1);
    await expect(overlaysOf(stage())).rejects.toThrow('The stage pass needs a "title" style with a box: use the phoneStage preset, or add one.');
  });

  it("asks for the cut first", { timeout: 5000 }, async () => {
    expect.assertions(1);
    await expect(overlaysOf(stage(), { timeline })).rejects.toThrow("Run the cut pass first.");
  });

  it("is keyed by its options", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(stage({ title: "Add a customer" }).settings).toStrictEqual({ title: "Add a customer" });
  });
});

describe("stage and the brand's logo", () => {
  it("refuses a logo that isn't a PNG rather than squashing it square", { timeout: 5000 }, async () => {
    expect.assertions(1);
    await onBench(async ({ context }) => {
      // A JPEG's first bytes: its size isn't where a PNG keeps it.
      const logo = await context.store.put("brand/logo.jpg", Uint8Array.from([0xFF, 0xD8, 0xFF, 0xE0, ...Array.from({ length: 40 }, () => 0)]));
      await expect(stage().run(onStage, { ...context, brand: { logo, name: "Example" } })).rejects.toThrow(
        "The brand's logo brand/logo.jpg isn't a PNG: Quentin reads a logo's size from PNG only, so give the brand a PNG logo.",
      );
    });
  });
});

describe("stage without a title", () => {
  it("falls back to the goal for a timeline recorded without a title", { timeout: 5000 }, async () => {
    expect.assertions(1);
    const { title: _title, ...untitled } = timeline;
    await expect(overlaysOf(stage(), { ...onStage, timeline: untitled })).resolves.toContainEqual({
      at: 0,
      duration: 7525,
      kind: "text",
      rect: TITLE_BOX,
      style: "title",
      text: "Add a new customer named Omar with his phone number, and save.",
    });
  });
});
