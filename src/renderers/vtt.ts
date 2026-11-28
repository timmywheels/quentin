/**
 * The captions as a WebVTT file, for players, YouTube and screen readers: the same words and
 * timings the film shows, written to the store as renders/<timeline id>.vtt.
 */
import type { Caption } from "#formats/composition";
import type { Ms } from "#formats/timeline";
import type { Renderer } from "#contracts/plugins";
import { composed } from "#renderers/composed";
import { renderName } from "#core/project";

const MS_PER_SECOND = 1000,
  SECONDS_PER_MINUTE = 60,
  MINUTES_PER_HOUR = 60,
  TWO_DIGITS = 2,
  THREE_DIGITS = 3,
  /**
   * A time part, zero-padded.
   * @param {number} value - Zero or more.
   * @param {number} digits - How many digits.
   * @returns {string} The padded number.
   */
  pad = (value: number, digits: number): string => String(value).padStart(digits, "0"),
  /**
   * A time as WebVTT writes it.
   * @param {Ms} ms - Milliseconds on the film's clock.
   * @returns {string} HH:MM:SS.mmm
   */
  vttTime = (ms: Ms): string => {
    const whole = Math.round(ms),
      seconds = Math.floor(whole / MS_PER_SECOND),
      minutes = Math.floor(seconds / SECONDS_PER_MINUTE);
    return `${pad(Math.floor(minutes / MINUTES_PER_HOUR), TWO_DIGITS)}:${pad(minutes % MINUTES_PER_HOUR, TWO_DIGITS)}:${pad(seconds % SECONDS_PER_MINUTE, TWO_DIGITS)}.${pad(whole % MS_PER_SECOND, THREE_DIGITS)}`;
  },
  /**
   * A caption's text as a cue's payload: markup characters escaped (which also keeps "-->"
   * out), and blank lines closed up, since a blank line would end the cue.
   * @param {string} text - The caption's text.
   * @returns {string} The payload.
   */
  payload = (text: string): string =>
    text
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll(/\r?\n(?:\s*\r?\n)+/gu, "\n")
      .trim(),
  /**
   * Captions as a WebVTT file, in time order.
   * @param {Caption[]} captions - The composition's captions.
   * @returns {string} The file's contents.
   */
  webVtt = (captions: readonly Caption[]): string => {
    const cues = captions
      .toSorted((first, second) => first.at - second.at)
      .map((caption) => `${vttTime(caption.at)} --> ${vttTime(caption.at + caption.duration)}\n${payload(caption.text)}\n`);
    return ["WEBVTT\n", ...cues].join("\n");
  },
  /**
   * The WebVTT renderer.
   * @returns {Renderer} A renderer for "vtt".
   */
  vtt = (): Renderer => ({
    formats: ["vtt"],
    render: async (build, format, store) => {
      if (format !== "vtt") {
        throw new Error(`The vtt renderer makes captions files ("vtt"); it can't make "${format}".`);
      }
      const text = webVtt(composed(build, "captions").captions),
        asset = await store.put(renderName(build.timeline.id, format), new TextEncoder().encode(text));
      return asset;
    },
  });

export { vtt, vttTime, webVtt };
