/**
 * The ffmpeg command line for a render, built without running anything: the inputs, the
 * filter graph, what goes into the file, and the encoder for the format.
 */
import type { Format, Job } from "#renderers/types";
import { inputIndex, when } from "#renderers/inputs";
import { filterGraph } from "#renderers/graph";

/** Visually clean screen recordings at a sensible size; each codec counts CRF its own way. */
const DEFAULT_CRF = { mp4: 20, webm: 32 },
  /**
   * The encoder arguments for a format. MP4 is H.264 in 4:2:0 with its index up front, so it
   * starts playing before it has downloaded; WebM is VP9 at constant quality.
   * @param {Format} format - The output format.
   * @param {number | null} crf - The quality, or null for the format's default.
   * @param {boolean} audio - Whether the film has sound.
   * @returns {string[]} The arguments.
   */
  encoding = (format: Format, crf: number | null, audio: boolean): string[] => {
    if (format === "gif") {
      return ["-loop", "0"];
    }
    if (format === "webm") {
      return ["-c:v", "libvpx-vp9", "-crf", String(crf ?? DEFAULT_CRF.webm), "-b:v", "0", "-row-mt", "1", "-deadline", "good", "-cpu-used", "4", ...when(audio, () => ["-c:a", "libopus", "-b:a", "128k"])];
    }
    return ["-c:v", "libx264", "-preset", "medium", "-crf", String(crf ?? DEFAULT_CRF.mp4), "-pix_fmt", "yuv420p", "-movflags", "+faststart", ...when(audio, () => ["-c:a", "aac", "-b:a", "192k"])];
  },
  /**
   * The film's metadata: the chapters, when there are any, and nothing from the footage (its
   * encoder, its recording date). Chapter titles travel as metadata, so the chapters file is
   * the metadata source; "-1" would strip their titles too.
   * @param {ReturnType<typeof filterGraph>["inputs"]} inputs - The render's inputs.
   * @returns {string[]} The arguments.
   */
  metadataArgs = (inputs: ReturnType<typeof filterGraph>["inputs"]): string[] => {
    if (!inputs.some((input) => input.role === "chapters")) {
      return ["-map_metadata", "-1"];
    }
    const chapters = String(inputIndex(inputs, "chapters"));
    return ["-map_chapters", chapters, "-map_metadata", chapters];
  },
  /**
   * The whole ffmpeg command line for a render, without the binary.
   * @param {Job} job - The render.
   * @returns {string[]} The arguments.
   */
  ffmpegArgs = (job: Job): string[] => {
    const { audio, graph, inputs } = filterGraph(job);
    return [
      "-hide_banner",
      "-loglevel",
      "error",
      "-nostdin",
      "-y",
      ...inputs.flatMap((input) => input.args),
      "-filter_complex",
      graph,
      "-map",
      "[video]",
      ...when(audio, () => ["-map", "[audio]"]),
      ...metadataArgs(inputs),
      ...encoding(job.format, job.crf, audio),
      job.output,
    ];
  };

export { ffmpegArgs };
