import { clipFrames, cutFootage, lay, place } from "#renderers/footage";
import { describe, expect, it } from "vitest";
import type { Composition } from "#formats/composition";
import { composition as example } from "#formats/examples/add-customer";

describe(cutFootage, () => {
  it("reads the footage once, evenly timed and padded past the last moment any clip shows, split per clip", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(cutFootage(example, 0)[0]).toBe("[0:v]fps=30,tpad=stop_mode=clone:stop_duration=9.1,split=7[s0][s1][s2][s3][s4][s5][s6]");
  });

  it("trims a stretch, speeds up a fast one, holds a frame, and cuts each to its whole frames", { timeout: 1000 }, () => {
    expect.hasAssertions();
    const statements = cutFootage(example, 0);
    expect(statements[1]).toBe("[s0]trim=start=0.7:end=1.5,setpts=PTS-STARTPTS,fps=30,tpad=stop_mode=clone:stop_duration=0.833,trim=end_frame=24,setpts=N/(30*TB)[c0]");
    expect(statements[4]).toBe("[s3]trim=start=4.35:end=6.1,setpts=(PTS-STARTPTS)/2,fps=30,tpad=stop_mode=clone:stop_duration=0.908,trim=end_frame=26,setpts=N/(30*TB)[c3]");
    expect(statements[5]).toBe("[s4]trim=start=6.1,trim=end_frame=1,loop=loop=-1:size=1,trim=end_frame=27,setpts=N/(30*TB)[c4]");
  });

  it("joins the clips back to back, and their frames add up to the film's length", { timeout: 1000 }, () => {
    expect.assertions(2);
    expect(cutFootage(example, 0).at(-1)).toBe("[c0][c1][c2][c3][c4][c5][c6]concat=n=7:v=1:a=0[film]");
    // 24 + 32 + 40 + 26 + 27 + 32 + 45 = 226, the film's 7.525s at 30 frames a second.
    expect(example.video.map((clip) => clipFrames(clip, 30))).toStrictEqual([24, 32, 40, 26, 27, 32, 45]);
  });

  it("leaves out clips shorter than half a frame, and refuses a film with nothing left", { timeout: 1000 }, () => {
    expect.assertions(2);
    const flicker: Composition = { ...example, duration: 10, video: [{ at: 0, from: 0, to: 10 }] };
    expect(cutFootage({ ...example, duration: 1010, video: [{ at: 0, from: 0, to: 10 }, { at: 10, from: 10, to: 1010 }] }, 0)[0]).toMatch(/split=1\[s0\]$/u);
    expect(() => cutFootage(flicker, 0)).toThrow("The composition has no video to render: its clips are all shorter than a frame.");
  });
});

describe(lay, () => {
  it("scales the film into its rect on a canvas-sized frame, so what marks it is drawn in canvas pixels", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(lay(example)("film", "v3")).toBe("[film]scale=1728:1080:flags=lanczos,format=yuv444p,pad=1920:1080:96:0[v3]");
  });
});

describe(place, () => {
  it("lays the framed film at its rect on a background as long as the film", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(place(example, { backdrop: null, mask: null })("v8", "v9")).toBe("color=c=0xF4F4F2FF:s=1920x1080:r=30:d=7.525,format=yuv444p[v9b];[v8]null[v9f];[v9b][v9f]overlay=x=96:y=0:format=yuv444[v9]");
  });

  it("shows the framed film through its mask, on black when the canvas has no background", { timeout: 1000 }, () => {
    expect.assertions(1);
    const { background: _unused, ...canvas } = example.canvas;
    expect(place({ ...example, canvas }, { backdrop: null, mask: 2 })("v8", "v9")).toBe(
      "color=c=0x000000FF:s=1920x1080:r=30:d=7.525,format=yuv444p[v9b];[v8]format=yuva444p[v9s];[2:v]scale=1728:1080,format=gray[v9m];[v9s][v9m]alphamerge[v9f];[v9b][v9f]overlay=x=96:y=0:format=yuv444[v9]",
    );
  });

  it("lays the backdrop over the background, under the footage", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(place(example, { backdrop: 1, mask: 2 })("v8", "v9")).toBe(
      "color=c=0xF4F4F2FF:s=1920x1080:r=30:d=7.525,format=yuv444p[v9bc];[1:v]scale=1920:1080,format=rgba[v9bd];[v9bc][v9bd]overlay=x=0:y=0:format=yuv444[v9b];[v8]format=yuva444p[v9s];[2:v]scale=1728:1080,format=gray[v9m];[v9s][v9m]alphamerge[v9f];[v9b][v9f]overlay=x=96:y=0:format=yuv444[v9]",
    );
  });
});
