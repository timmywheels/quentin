/**
 * The bottom of the picture: the footage cut into the film's clips and placed on the canvas.
 *
 * The footage is read once and split per clip, rather than opened once per clip, so a film of
 * a hundred clips holds one decoder. It is first made evenly timed at the canvas's rate,
 * because screen recordings skip frames while nothing moves, and a trim must find the frame
 * on screen at its start, not the next one recorded.
 */
import type { Clip, Composition } from "#formats/composition";
import { seconds, term } from "#renderers/ease";
import type { Layer } from "#renderers/types";
import type { Ms } from "#formats/timeline";
import { clipLength } from "#formats/validate";
import { ffmpegColour } from "#renderers/colour";

/** The canvas when a composition gives no background. */
const BLACK = "#000000",
  MS_PER_SECOND = 1000,
  NONE = 0,
  NORMAL_RATE = 1,
  /**
   * The canvas's background, as a source as long as the film.
   * @param {Composition} composition - The composition.
   * @returns {string} The source filter.
   */
  background = (composition: Composition): string => {
    const { canvas } = composition;
    return `color=c=${ffmpegColour(canvas.background ?? BLACK)}:s=${String(canvas.width)}x${String(canvas.height)}:r=${String(canvas.fps)}:d=${seconds(composition.duration)},format=yuv444p`;
  },
  /**
   * The canvas's background with the backdrop laid over it, when there is one.
   * @param {Composition} composition - The composition.
   * @param {number | null} backdrop - The backdrop's input index, or null for none.
   * @param {string} output - The label to write.
   * @returns {string} The statement(s).
   */
  canvasOf = (composition: Composition, backdrop: number | null, output: string): string => {
    const { canvas } = composition;
    if (backdrop === null) {
      return `${background(composition)}[${output}]`;
    }
    return `${background(composition)}[${output}c];[${String(backdrop)}:v]scale=${String(canvas.width)}:${String(canvas.height)},format=rgba[${output}d];[${output}c][${output}d]overlay=x=0:y=0:format=yuv444[${output}]`;
  },
  /**
   * The film's frame number at a moment. Clips start and end on whole frames, so they add up
   * to the film's length without drifting.
   * @param {Ms} ms - A time on the film's clock.
   * @param {number} fps - The canvas's frame rate.
   * @returns {number} The frame.
   */
  frameAt = (ms: Ms, fps: number): number => Math.round((ms * fps) / MS_PER_SECOND),
  /**
   * How many frames a clip fills.
   * @param {Clip} clip - The clip.
   * @param {number} fps - The canvas's frame rate.
   * @returns {number} Its frames; 0 for a clip shorter than half a frame.
   */
  clipFrames = (clip: Clip, fps: number): number => frameAt(clip.at + clipLength(clip), fps) - frameAt(clip.at, fps),
  /**
   * A numbered label.
   * @param {string} prefix - What it labels.
   * @param {number} index - Which one.
   * @returns {string} The label, bracketed.
   */
  label = (prefix: string, index: number): string => `[${prefix}${String(index)}]`,
  /**
   * The last moment of footage a clip shows.
   * @param {Clip} clip - The clip.
   * @returns {Ms} On the footage's clock.
   */
  lastShown = (clip: Clip): Ms => {
    if ("hold" in clip) {
      return clip.hold;
    }
    return clip.to;
  },
  /**
   * The footage layer: the footage scaled into its rect on a canvas-sized frame, so the cursor,
   * highlights and redactions drawn on it next land where their canvas pixels say. The camera
   * then cuts the rect back out, so what lies around it never shows.
   * @param {Composition} composition - The composition.
   * @returns {Layer} The layer.
   */
  lay = (composition: Composition): Layer => {
    const { canvas, footage } = composition,
      { rect } = footage;
    return (input, output) =>
      `[${input}]scale=${String(rect.width)}:${String(rect.height)}:flags=lanczos,format=yuv444p,pad=${String(canvas.width)}:${String(canvas.height)}:${String(rect.left)}:${String(rect.top)}[${output}]`;
  },
  /**
   * The framed footage (already the size of its rect) placed on the canvas's background and
   * backdrop, seen through its mask when it has one (white shows the footage, black what is under it).
   * @param {Composition} composition - The composition.
   * @param {{ backdrop: number | null; mask: number | null }} under - The backdrop's and the mask's input indexes, or null for none.
   * @returns {Layer} The layer.
   */
  place = (composition: Composition, under: { backdrop: number | null; mask: number | null }): Layer => {
    const { rect } = composition.footage,
      size = `${String(rect.width)}:${String(rect.height)}`;
    return (input, output) => {
      let placed = `[${input}]null[${output}f]`;
      if (under.mask !== null) {
        placed = `[${input}]format=yuva444p[${output}s];[${String(under.mask)}:v]scale=${size},format=gray[${output}m];[${output}s][${output}m]alphamerge[${output}f]`;
      }
      return `${canvasOf(composition, under.backdrop, `${output}b`)};${placed};[${output}b][${output}f]overlay=x=${String(rect.left)}:y=${String(rect.top)}:format=yuv444[${output}]`;
    };
  },
  /**
   * Restarts a clip's clock at zero, sped up by its rate.
   * @param {number} rate - 1 for real time, 2 for twice as fast.
   * @returns {string} The setpts filter.
   */
  speed = (rate: number): string => {
    if (rate === NORMAL_RATE) {
      return "setpts=PTS-STARTPTS";
    }
    return `setpts=(PTS-STARTPTS)/${term(rate)}`;
  },
  /**
   * The filters that turn the evenly timed footage into one clip: one frame looped for a hold,
   * or a stretch trimmed, sped up and padded with its last frame (so the clips after it start
   * on time even when the footage runs short). Each is cut to its exact frame count and
   * restamped on the film's frame clock.
   * @param {Clip} clip - The clip.
   * @param {number} frames - Its frame count.
   * @param {number} fps - The canvas's frame rate.
   * @returns {string} The filter chain.
   */
  clipFilters = (clip: Clip, frames: number, fps: number): string => {
    const fit = `trim=end_frame=${String(frames)},setpts=N/(${String(fps)}*TB)`;
    if ("hold" in clip) {
      return `trim=start=${seconds(clip.hold)},trim=end_frame=1,loop=loop=-1:size=1,${fit}`;
    }
    return `trim=start=${seconds(clip.from)}:end=${seconds(clip.to)},${speed(clip.rate ?? NORMAL_RATE)},fps=${String(fps)},tpad=stop_mode=clone:stop_duration=${seconds(clipLength(clip) + MS_PER_SECOND / fps)},${fit}`;
  },
  /**
   * The footage cut into the film: evenly timed, padded past its end (so a clip or hold near
   * the end always has a frame), split once per clip, and the clips joined back to back.
   * @param {Composition} composition - The composition.
   * @param {number} input - The footage's input index.
   * @returns {string[]} The statements, ending in the label "film".
   */
  cutFootage = (composition: Composition, input: number): string[] => {
    const { fps } = composition.canvas,
      clips = composition.video.map((clip) => ({ clip, frames: clipFrames(clip, fps) })).filter((one) => one.frames > NONE),
      padding = seconds(Math.max(NONE, ...composition.video.map((clip) => lastShown(clip)))),
      split = `[${String(input)}:v]fps=${String(fps)},tpad=stop_mode=clone:stop_duration=${padding},split=${String(clips.length)}${clips.map((_one, index) => label("s", index)).join("")}`,
      pieces = clips.map((one, index) => `${label("s", index)}${clipFilters(one.clip, one.frames, fps)}${label("c", index)}`),
      join = `${clips.map((_one, index) => label("c", index)).join("")}concat=n=${String(clips.length)}:v=1:a=0[film]`;
    if (clips.length === NONE) {
      throw new Error("The composition has no video to render: its clips are all shorter than a frame.");
    }
    return [split, ...pieces, join];
  };

export { clipFrames, cutFootage, frameAt, lay, place };
