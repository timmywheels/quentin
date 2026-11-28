import { CLOCK, darkPixels, frameAt, looksLike, loudest, onFilm, pixel, probe, sharpness } from "#renderers/fixture.media";
import { describe, expect, it } from "vitest";
import type { Frame } from "#renderers/fixture.media";
import { LEVELS_PER_SECOND } from "#renderers/films.media";

/** The film's second, and the footage's second it should show. */
type Moment = [number, number];

const BACKGROUND = [244, 244, 242],
  HIGHLIGHT = [255, 194, 26],
  /* 0.5s in plus 1s; the frame at 2.5s, held; 3s in plus 1s at double speed; 6.8s. The time square
     steps once a footage frame (0.04s), and colour conversion shifts it a level or two. */
  MOMENTS: Moment[] = [
    [1, 1.5],
    [2.2, 2.5],
    [2.8, 2.5],
    [4, 5],
    [4.9, 6.8],
  ],
  ONE_FRAME = 1 / 30,
  RED = [255, 0, 0],
  WHITE = [255, 255, 255],
  /**
   * Whether the masked film shows the canvas outside the disc and the footage inside it.
   * @param {string} file - The film.
   * @returns {Promise<boolean[]>} The rect's corner is canvas; its middle is not.
   */
  lookThroughMask = async (file: string): Promise<boolean[]> => {
    const frame = await frameAt(file, 1);
    return [looksLike(frame, [175, 35], [[32, 32, 32], 3]), looksLike(frame, [320, 180], [[32, 32, 32], 3])];
  },
  /**
   * Whether a film shows the footage it should at each moment, read from the time square.
   * @param {string} file - The film.
   * @param {Moment[]} moments - When, and what it should show.
   * @param {number} scale - The film's size against the canvas (a GIF is half).
   * @returns {Promise<boolean>} True when every moment is within 0.15s of footage.
   */
  onTime = async (file: string, moments: Moment[], scale: number): Promise<boolean> => {
    const levels = await Promise.all(
      moments.map(async ([seconds]) => {
        const frame = await frameAt(file, seconds);
        return pixel(frame, Math.round(CLOCK.left * scale), Math.round(CLOCK.top * scale))[1] ?? 0;
      }),
    );
    return levels.every((level, index) => Math.abs(level / LEVELS_PER_SECOND - (moments[index]?.[1] ?? 0)) < 0.15);
  },
  /**
   * What an MP4 of the everything composition shows and sounds like.
   * @param {string} file - The film.
   * @returns {Promise<Record<string, unknown>>} One entry per part of the composition.
   */
  lookAtMp4 = async (file: string): Promise<Record<string, unknown>> => {
    const [{ chapters, format, streams }, resting, pressed, during, later, after, zoomed, timed, quiet, voiced] = await Promise.all([
        probe(file),
        frameAt(file, 1.1),
        frameAt(file, 1.25),
        frameAt(file, 1.5),
        frameAt(file, 2.5),
        frameAt(file, 3.5),
        frameAt(file, 6),
        onTime(file, MOMENTS, 1),
        loudest(file, 0, 0.9),
        loudest(file, 1.2, 1.5),
      ]),
      aboveCaption = { height: 6, left: 760, top: 988, width: 400 },
      beside = sharpness(during, { height: 200, left: 800, top: 500, width: 400 });
    return {
      background: looksLike(during, [40, 540], [BACKGROUND, 3]),
      caption: [darkPixels(during, aboveCaption) > 0.9 * 400 * 6, darkPixels(after, aboveCaption)],
      chapters: chapters.map((chapter) => chapter.tags?.title),
      cursor: [looksLike(resting, [1405, 316], [WHITE, 30]), looksLike(pressed, [1404, 313], [WHITE, 30])],
      duration: Math.abs(Number(format.duration) - 7) <= 2 * ONE_FRAME,
      highlight: [looksLike(during, [1290, 300], [HIGHLIGHT, 40]), looksLike(later, [1290, 300], [HIGHLIGHT, 40])],
      image: looksLike(resting, [1850, 1010], [RED, 40]),
      redacted: [beside > 150, sharpness(during, { height: 200, left: 300, top: 500, width: 400 }) < beside / 10],
      sound: [quiet < -60, voiced > -30],
      streams: streams.filter((stream) => stream.codec_type !== "data").map((stream) => `${stream.codec_name} ${String(stream.width ?? "")}`),
      timed,
      title: [darkPixels(during, { height: 50, left: 240, top: 6, width: 400 }) > 300, darkPixels(during, { height: 50, left: 1300, top: 6, width: 300 })],
      zoomed: looksLike(zoomed, [40, 540], [BACKGROUND, 3]),
    };
  },
  /**
   * A look at a film's streams, whether it runs the composition's length, and whether it is on time.
   * @param {number} scale - The film's size against the canvas.
   * @param {number} slack - How far its length may be off, in seconds.
   * @returns {(file: string) => Promise<Record<string, unknown>>} The look: the streams by codec and size, the length and the timing.
   */
  lookAtStreams =
    (scale: number, slack: number): ((file: string) => Promise<Record<string, unknown>>) =>
    async (file) => {
      const [{ format, streams }, timed] = await Promise.all([probe(file), onTime(file, [[4, 5]], scale)]);
      return {
        duration: Math.abs(Number(format.duration) - 7) <= slack,
        streams: streams.map((stream) => [stream.codec_name, stream.width ?? 0, stream.height ?? 0]),
        timed,
      };
    },
  /**
   * The footage second a half-size film's time square shows.
   * @param {Frame} frame - The frame.
   * @returns {number} Seconds.
   */
  shown = (frame: Frame): number => (pixel(frame, 25, 25)[1] ?? 0) / LEVELS_PER_SECOND,
  /**
   * The long film's length, and the footage second its time square shows (at half size, 25, 25)
   * while the footage lasts, after it ends, and in the hold after the long clip.
   * @param {string} file - The film.
   * @returns {Promise<Record<string, boolean>>} Whether it runs 6s, shows second 9 at 1s, the last
   * frame (just under 10s) at 4.5s, and the held fifth second at 5.5s.
   */
  lookAtLong = async (file: string): Promise<Record<string, boolean>> => {
    const [{ format }, early, late, held] = await Promise.all([probe(file), frameAt(file, 1), frameAt(file, 4.5), frameAt(file, 5.5)]);
    return {
      duration: Math.abs(Number(format.duration) - 6) <= 0.1,
      early: Math.abs(shown(early) - 9) < 0.15,
      held: Math.abs(shown(held) - 5) < 0.15,
      late: Math.abs(shown(late) - 10) < 0.25,
    };
  };

describe("ffmpeg renders a composition", () => {
  it("as an MP4 with every part in its place, at its moment", { timeout: 120_000 }, async () => {
    expect.assertions(1);
    await expect(onFilm("mp4", lookAtMp4)).resolves.toStrictEqual({
      background: true,
      // Dark above the caption's words (centred in its 965 to 1075 box) while it lasts, then gone.
      caption: [true, 0],
      chapters: ["Open the form", "Fill it in; save"],
      // White inside the arrow, below and right of its tip: at rest, and pressed (smaller).
      cursor: [true, true],
      duration: true,
      // On the outline just outside the highlighted rect once it has faded in, gone after.
      highlight: [true, false],
      image: true,
      // The rect beside it is sharp; the redacted one has almost no sharp edges left.
      redacted: [true, true],
      // Silent before the voice's moment, and the tone (which peaks at -18 dB) after it.
      sound: [true, true],
      streams: ["h264 1920", "aac "],
      timed: true,
      // A title whose font doesn't exist still shows, in a fallback; nothing beside it.
      title: [true, 0],
      // Zoomed in on the footage, the canvas beside it stays canvas.
      zoomed: true,
    });
  });

  it("as a WebM of VP9 and Opus", { timeout: 120_000 }, async () => {
    expect.assertions(1);
    await expect(onFilm("webm", lookAtStreams(1, 2 * ONE_FRAME))).resolves.toStrictEqual({
      duration: true,
      streams: [
        ["vp9", 1920, 1080],
        ["opus", 0, 0],
      ],
      timed: true,
    });
  });

  it("as a silent GIF at most 960 wide, at a lower frame rate", { timeout: 120_000 }, async () => {
    expect.assertions(1);
    await expect(onFilm("gif", lookAtStreams(0.5, 2 / 12))).resolves.toStrictEqual({ duration: true, streams: [["gif", 960, 540]], timed: true });
  });

  it("with its footage seen through its mask", { timeout: 120_000 }, async () => {
    expect.assertions(1);
    await expect(onFilm("masked", lookThroughMask)).resolves.toStrictEqual([true, false]);
  });
});

describe("ffmpeg renders a clip past the footage's end", () => {
  it("as the footage's last frame for the rest of the clip, not black or a shorter film", { timeout: 120_000 }, async () => {
    expect.assertions(1);
    // The clip starts 2s before the footage's end at 10s and asks for 3s past it; a hold follows.
    await expect(onFilm("long", lookAtLong)).resolves.toStrictEqual({ duration: true, early: true, held: true, late: true });
  });
});
