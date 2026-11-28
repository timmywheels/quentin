import { describe, expect, it } from "vitest";
import type { Composition } from "#formats/composition";
import { captionsFile } from "#renderers/ass";
import { cjkFor } from "#renderers/work";
import { composition as example } from "#formats/examples/add-customer";
import { filterPath } from "#renderers/layers";
import path from "node:path";
import { runPrinted } from "#core/exec";
import { tempDir } from "#core/temp.fixture";
import { writeFile } from "node:fs/promises";

/* Chinese, Japanese and Korean captions in Arial, which has none of their characters. libass logs
   "failed to find any fallback" for each character it then draws as an empty box. */
const CJK: Composition = {
    ...example,
    captions: [
      { at: 0, duration: 1000, style: "caption", text: "添加新客户 Omar" },
      { at: 0, duration: 1000, style: "caption", text: "顧客を追加しました" },
      { at: 0, duration: 1000, style: "caption", text: "고객 추가" },
    ],
    styles: { caption: { background: "#141414E6", box: { height: 300, left: 288, top: 700, width: 1344 }, color: "#FFFFFF", font: "Arial", size: 44 } },
  },
  /**
   * A composition's captions file, as the renderer writes it on this machine.
   * @param {Composition} composition - The composition.
   * @returns {Promise<string>} Where the file is.
   */
  captionsOnDisk = async (composition: Composition): Promise<string> => {
    const file = path.join(await tempDir(), "captions.ass");
    await writeFile(file, captionsFile(composition, [], cjkFor(process.platform)));
    return file;
  },
  /**
   * What libass says while it draws a captions file on one frame.
   * @param {Composition} composition - The composition whose captions to draw.
   * @returns {Promise<string>} ffmpeg's log at verbose level, where libass reports its font choices.
   */
  libassLog = async (composition: Composition): Promise<string> => {
    const file = await captionsOnDisk(composition),
      { stderr } = await runPrinted("ffmpeg", ["-hide_banner", "-v", "verbose", "-f", "lavfi", "-i", "color=black:s=1920x1080:d=1", "-vf", `ass=filename=${filterPath(file)}`, "-frames:v", "1", "-f", "null", "-"]);
    return stderr;
  };

describe("ffmpeg's captions", () => {
  it("draws Chinese, Japanese and Korean in a font that has them, not empty boxes", async () => {
    expect.assertions(2);
    const log = await libassLog(CJK);
    expect(log).toContain("fontselect");
    expect(log).not.toContain("failed to find any fallback");
  }, 120_000);
});
