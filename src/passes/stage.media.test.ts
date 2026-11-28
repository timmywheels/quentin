import type { Build, PassContext } from "#contracts/plugins";
import { cutBuild, cutFilm, onBench } from "#passes/look-fixture";
import { describe, expect, it } from "vitest";
import { backdrop } from "#passes/backdrop";
import { run } from "#core/exec";
import { stage } from "#passes/stage";

/* A phone's screen on the left third of the canvas, with the title beside it. */
const onStage: Build = {
  ...cutBuild,
  composition: {
    ...cutFilm,
    footage: { ...cutFilm.footage, rect: { height: 960, left: 99, top: 60, width: 442 } },
    styles: { ...cutFilm.styles, title: { box: { height: 220, left: 720, top: 300, width: 1080 }, color: "#141414", font: "Inter", size: 72 } },
  },
},
  /**
   * Stages the example and asks ffprobe what it makes of the mask.
   * @param {{ context: PassContext }} bench - The test's context.
   * @returns {Promise<string>} ffprobe's description of the mask's one stream.
   */
  probed = async ({ context }: { context: PassContext }): Promise<string> => {
    const made = await stage().run(onStage, context),
      mask = made.composition?.footage.mask ?? cutFilm.footage.asset,
      stdout = await run("ffprobe", ["-v", "error", "-show_entries", "stream=width,height,pix_fmt", "-of", "csv=p=0", context.store.path(mask)]);
    return stdout.trim();
  },
  /**
   * Draws a phone round the staged screen and asks ffprobe what it makes of the backdrop.
   * @param {{ context: PassContext }} bench - The test's context.
   * @returns {Promise<string>} ffprobe's description of the backdrop's one stream.
   */
  probedPhone = async ({ context }: { context: PassContext }): Promise<string> => {
    const made = await backdrop("#E0E7FF", { device: true }).run(onStage, context),
      drawn = made.composition?.backdrop ?? cutFilm.footage.asset,
      stdout = await run("ffprobe", ["-v", "error", "-show_entries", "stream=width,height,pix_fmt", "-of", "csv=p=0", context.store.path(drawn)]);
    return stdout.trim();
  };

describe("stage with ffmpeg", () => {
  it("writes a mask ffmpeg reads as an 8-bit grey image the size of the screen", { timeout: 30_000 }, async () => {
    expect.assertions(1);
    await expect(onBench(probed)).resolves.toBe("442,960,gray");
  });

  it("writes the phone round the screen as a backdrop ffmpeg reads as an RGBA image the canvas's size", { timeout: 30_000 }, async () => {
    expect.assertions(1);
    await expect(onBench(probedPhone)).resolves.toBe("1920,1080,rgba");
  });
});
