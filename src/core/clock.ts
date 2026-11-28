/**
 * Moving between the two clocks. The footage runs on the timeline's (source) clock; the film
 * runs on the composition's (output) clock, made of clips cut from the footage. Every pass
 * that places something on the film at the moment an action happened goes through here.
 */
import type { Clip, HoldClip, PlayClip } from "#formats/composition";
import type { Ms } from "#formats/timeline";
import { clipLength } from "#formats/validate";

const FILM_START = 0,
  LAST = -1,
  NORMAL_RATE = 1,
  /**
   * Whether a clip plays footage (rather than holding a frame).
   * @param {Clip} clip - Any clip.
   * @returns {boolean} True for footage that plays.
   */
  plays = (clip: Clip): clip is PlayClip => !("hold" in clip),
  /**
   * The footage a playing clip shows at a film moment inside it.
   * @param {PlayClip} clip - A clip that plays footage.
   * @param {Ms} output - A time on the film's clock, inside the clip.
   * @returns {Ms} The time on the footage's clock.
   */
  footageAt = (clip: PlayClip, output: Ms): Ms => clip.from + (output - clip.at) * (clip.rate ?? NORMAL_RATE),
  /**
   * When one clip first shows footage from a moment on.
   * @param {Clip} clip - Any clip.
   * @param {Ms} source - A time on the footage's clock.
   * @returns {Ms | null} The time on the film's clock, or null when the clip shows only footage before it.
   */
  clipShowsFrom = (clip: Clip, source: Ms): Ms | null => {
    if (!plays(clip)) {
      if (clip.hold < source) {
        return null;
      }
      return clip.at;
    }
    if (clip.to < source) {
      return null;
    }
    return clip.at + Math.max(FILM_START, source - clip.from) / (clip.rate ?? NORMAL_RATE);
  },
  /**
   * When the film first shows a moment of the footage. A moment where a hold splits the
   * footage is the start of the clip that plays on from it, not the end of the one before:
   * that is when the action there happens on screen, after the hold.
   * @param {Clip[]} video - The composition's clips.
   * @param {Ms} source - A time on the footage's clock.
   * @returns {Ms | null} The time on the film's clock, or null when that moment was cut.
   */
  outputTime = (video: readonly Clip[], source: Ms): Ms | null => {
    const played = video.filter((candidate) => plays(candidate)),
      first = played.find((candidate) => source >= candidate.from && source <= candidate.to),
      clip = played.find((candidate) => first?.to === source && candidate.from === source) ?? first;
    if (!clip) {
      return null;
    }
    return clip.at + (source - clip.from) / (clip.rate ?? NORMAL_RATE);
  },
  /**
   * When the film is nearest to a moment of the footage: the moment itself when it was kept,
   * otherwise the start of the first clip after it (or the end of the film).
   * @param {Clip[]} video - The composition's clips.
   * @param {Ms} source - A time on the footage's clock.
   * @returns {Ms} A time on the film's clock.
   */
  nearestOutputTime = (video: readonly Clip[], source: Ms): Ms => {
    const after = video.filter((candidate) => plays(candidate)).find((candidate) => candidate.from > source),
      exact = outputTime(video, source),
      last = video.at(LAST);
    if (exact !== null) {
      return exact;
    }
    if (after) {
      return after.at;
    }
    if (last) {
      return last.at + clipLength(last);
    }
    return FILM_START;
  },
  /**
   * When the film first shows footage from a moment on: the earliest point of any clip, a hold
   * included, showing that moment or a later one. A screen that appears at a moment is on
   * the film from then, even while a hold before the next action shows it.
   * @param {Clip[]} video - The composition's clips.
   * @param {Ms} source - A time on the footage's clock.
   * @returns {Ms} A time on the film's clock; the end of the film when nothing from then on is shown.
   */
  firstShownFrom = (video: readonly Clip[], source: Ms): Ms => {
    const times = video.map((clip) => clipShowsFrom(clip, source)).filter((time) => time !== null);
    if (times.length === FILM_START) {
      return nearestOutputTime(video, source);
    }
    return Math.min(...times);
  },
  /**
   * What footage the film shows at a moment: the frame being played or held.
   * @param {Clip[]} video - The composition's clips.
   * @param {Ms} output - A time on the film's clock.
   * @returns {Ms | null} The time on the footage's clock, or null past the end of the film.
   */
  sourceTime = (video: readonly Clip[], output: Ms): Ms | null => {
    const clip = video.find((candidate) => output >= candidate.at && output < candidate.at + clipLength(candidate));
    if (!clip) {
      return null;
    }
    if ("hold" in clip) {
      return (clip satisfies HoldClip).hold;
    }
    return footageAt(clip, output);
  };

export { firstShownFrom, footageAt, nearestOutputTime, outputTime, sourceTime };
