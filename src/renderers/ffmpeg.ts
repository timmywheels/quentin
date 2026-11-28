/**
 * The ffmpeg renderer: a composition into an MP4, WebM or GIF in one ffmpeg run, written to
 * the store as renders/<timeline id>.<format>. Every part of the composition is drawn: the
 * clips (trimmed, sped up, held), the footage placed and masked on the canvas, redactions,
 * highlights, images, text, the cursor, the camera, captions, chapters and the mixed sound.
 *
 * The command line comes from a pure function (`ffmpegArgs` in args.ts), so all of that can
 * be tested without ffmpeg installed.
 */
import type { Format } from "#renderers/types";
import type { Renderer } from "#contracts/plugins";
import { renderFilm } from "#renderers/film";
import { renderName } from "#core/project";

const FORMATS: readonly Format[] = ["mp4", "webm", "gif"],
  /**
   * A requested format, once it is one this renderer makes.
   * @param {string} format - What was asked for.
   * @returns {Format} The format.
   */
  formatOf = (format: string): Format => {
    const known = FORMATS.find((one) => one === format);
    if (!known) {
      throw new Error(`The ffmpeg renderer makes ${FORMATS.join(", ")}; it can't make "${format}".`);
    }
    return known;
  },
  /**
   * The ffmpeg renderer.
   * @param {{ binary?: string; crf?: number }} [options] - The ffmpeg to run (default: `ffmpeg` on
   * the PATH) and a constant rate factor for the video formats (default: 20 for MP4, 32 for WebM).
   * @returns {Renderer} A renderer for "mp4", "webm" and "gif".
   */
  ffmpeg = (options: { binary?: string; crf?: number } = {}): Renderer => ({
    formats: FORMATS,
    render: async (build, format, store) => {
      const film = await renderFilm({ binary: options.binary ?? "ffmpeg", crf: options.crf ?? null }, { build, format: formatOf(format), name: renderName(build.timeline.id, format), store });
      return film;
    },
  });

export { ffmpeg };
