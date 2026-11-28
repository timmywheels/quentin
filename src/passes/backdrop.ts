/**
 * The backdrop pass: paints the canvas behind the footage, a colour or two for a soft
 * diagonal gradient, the way a browser window's backdrop is painted. For a look that puts the
 * footage on the canvas without a window, such as the phone stage, which can also have a
 * phone drawn around the footage (`device`).
 */
import type { Background } from "#passes/window-chrome";
import type { Composition } from "#formats/composition";
import type { Pass } from "#contracts/plugins";
import { drawBackground } from "#passes/window-chrome";
import { drawPhone } from "#passes/phone-device";
import { film } from "#passes/look";
import { hashBytes } from "#core/hash";

/** What the backdrop draws besides the background. */
interface BackdropOptions {
  /** Draws a phone around the footage: a bezel, side buttons and a shadow. */
  device?: boolean;
}

const HASH_LENGTH = 16,
  START = 0,
  VERSION = 1,
  /**
   * The backdrop's picture: the background, with a phone around the footage when asked.
   * @param {Composition} composition - The film, for its canvas and where the footage sits.
   * @param {Background} background - The background.
   * @param {BackdropOptions} options - Whether to draw a phone.
   * @returns {Promise<Uint8Array>} The PNG.
   */
  drawn = async (composition: Composition, background: Background, options: BackdropOptions): Promise<Uint8Array> => {
    if (options.device === true) {
      const phone = await drawPhone(composition.canvas, composition.footage.rect, background);
      return phone;
    }
    const plain = await drawBackground(composition.canvas, background);
    return plain;
  },
  /**
   * The backdrop pass.
   * @param {Background} background - One colour, or two for a soft diagonal gradient from top left.
   * @param {BackdropOptions} [options] - Whether to draw a phone around the footage; default not.
   * @returns {Pass} The pass.
   */
  backdrop = (background: Background, options: BackdropOptions = {}): Pass => ({
    name: "backdrop",
    run: async (build, context) => {
      const { composition } = film(build),
        png = await drawn(composition, background, options),
        asset = await context.store.put(`backdrop/${hashBytes(png).slice(START, HASH_LENGTH)}.png`, png);
      return { ...build, composition: { ...composition, backdrop: asset } };
    },
    settings: { background, ...(options.device === true && { device: true }) },
    uses: [],
    version: VERSION,
  });

export { backdrop };
export type { BackdropOptions };
