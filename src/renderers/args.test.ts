import { describe, expect, it } from "vitest";
import type { Composition } from "#formats/composition";
import type { Job } from "#renderers/types";
import { composition as example } from "#formats/examples/add-customer";
import { ffmpegArgs } from "#renderers/args";

const silent: Composition = { ...example, audio: [], chapters: [] },
  /**
   * A render of a composition, with the store at /store, the work files in /work and the film at /work/film.
   * @param {Composition} composition - The composition.
   * @param {Job["format"]} format - The output format.
   * @param {number | null} crf - The quality, or null for the default.
   * @returns {Job} The job.
   */
  job = (composition: Composition, format: Job["format"], crf: number | null): Job => ({
    composition,
    crf,
    format,
    output: `/work/film.${format}`,
    path: (asset) => `/store/${asset.path}`,
    work: "/work",
  }),
  /**
   * The arguments after the filter graph (what goes into the file and how it is encoded), as one line.
   * @param {Composition} composition - The composition.
   * @param {Job["format"]} format - The output format.
   * @param {number | null} crf - The quality, or null for the default.
   * @returns {string} The output arguments.
   */
  outputArgs = (composition: Composition, format: Job["format"], crf: number | null): string => {
    const args = ffmpegArgs(job(composition, format, crf));
    return args.slice(args.indexOf("-filter_complex") + 2).join(" ");
  };

describe(ffmpegArgs, () => {
  it("reads every input, quietly and without prompting, and runs one filter graph", { timeout: 1000 }, () => {
    expect.assertions(2);
    const args = ffmpegArgs(job(example, "mp4", null));
    expect(args.slice(0, 7)).toStrictEqual(["-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-i", "/store/add-customer/footage.mp4"]);
    expect(args.filter((arg) => arg === "-i")).toHaveLength(10);
  });

  it("makes an MP4 of H.264 that starts playing before it downloads, with AAC sound and the chapters", { timeout: 1000 }, () => {
    expect.assertions(1);
    // The chapters file is the tenth input; the film's metadata comes from it too, keeping their titles.
    expect(outputArgs(example, "mp4", null)).toBe(
      "-map [video] -map [audio] -map_chapters 9 -map_metadata 9 -c:v libx264 -preset medium -crf 20 -pix_fmt yuv420p -movflags +faststart -c:a aac -b:a 192k /work/film.mp4",
    );
  });

  it("makes a WebM of VP9 and Opus at the quality asked for", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(outputArgs(example, "webm", 28)).toBe(
      "-map [video] -map [audio] -map_chapters 9 -map_metadata 9 -c:v libvpx-vp9 -crf 28 -b:v 0 -row-mt 1 -deadline good -cpu-used 4 -c:a libopus -b:a 128k /work/film.webm",
    );
  });

  it("makes a looping GIF with no sound, chapters or footage metadata", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(outputArgs(example, "gif", null)).toBe("-map [video] -map_metadata -1 -loop 0 /work/film.gif");
  });

  it("leaves sound out of a silent film, and the footage's metadata out of every film", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(outputArgs(silent, "mp4", 18)).toBe("-map [video] -map_metadata -1 -c:v libx264 -preset medium -crf 18 -pix_fmt yuv420p -movflags +faststart /work/film.mp4");
  });
});
