/**
 * Screenshots for the guide's redaction tests: the example's four screens as one noisy PNG at
 * half the 1440×900 viewport, so the Phone field (480, 300, 480×44 in the viewport) is at
 * (240, 150, 240×22) on them, and a look at what the guide copied.
 */
import { cutBuild, cutFilm } from "#passes/look-fixture";
import type { Build } from "#contracts/plugins";
import { decodePng } from "#renderers/png-read";
import { encodePng } from "#core/png";
import { folderStore } from "#core/store";
import { guide } from "#renderers/guide";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { tempDir } from "#core/temp.fixture";

/** What a test can look at once the guide is rendered. */
interface Rendered {
  /** Which pixels of a copied screenshot differ from the original: any inside the Phone field, and how many outside it. */
  changed: (name: string) => Promise<{ inside: boolean; outside: number }>;
  /** Whether each copied screenshot is the original, byte for byte. */
  untouched: (names: string[]) => Promise<boolean[]>;
}

const WIDTH = 720,
  HEIGHT = 450,
  RGBA = 4,
  /** Noise: each byte a prime step on from the last, wrapped at a prime, so neighbours never match. */
  NOISE = { range: 251, step: 7919 },
  SCREENS = ["list", "form", "named", "filled"],
  /** The Phone field on the canvas: 1.2× the viewport's, from left 96. */
  PHONE = { height: 53, left: 672, top: 360, width: 576 },
  /** The field on the screenshots. The canvas rounds its 52.8 height up, so it reaches row 172. */
  ON_SHOT = { bottom: 173, left: 240, right: 480, top: 150 },
  /**
   * The cut example with the Phone field blurred from a moment for a while.
   * @param {number} at - When the blur starts on the film.
   * @param {number} duration - How long it lasts.
   * @returns {Build} The build.
   */
  phoneBlurred = (at: number, duration: number): Build => ({ ...cutBuild, composition: { ...cutFilm, overlays: [...cutFilm.overlays, { at, duration, kind: "redact", rect: PHONE }] } }),
  /**
   * Whether a pixel of a screenshot is inside the Phone field.
   * @param {number} pixel - The pixel's index.
   * @returns {boolean} True inside.
   */
  inPhone = (pixel: number): boolean => {
    const left = pixel % WIDTH,
      top = Math.floor(pixel / WIDTH);
    return left >= ON_SHOT.left && left < ON_SHOT.right && top >= ON_SHOT.top && top < ON_SHOT.bottom;
  },
  /**
   * A screenshot of noise: every pixel different from its neighbours, so any blur shows.
   * @returns {Promise<Uint8Array>} The PNG.
   */
  noise = async (): Promise<Uint8Array> => {
    const pixels = Uint8Array.from({ length: WIDTH * HEIGHT * RGBA }, (_byte, index) => (index * NOISE.step) % NOISE.range),
      png = await encodePng({ format: "rgba", height: HEIGHT, pixels, width: WIDTH });
    return png;
  },
  /**
   * The pixels of one copy that differ from the original.
   * @param {Uint8Array} copy - The copied PNG.
   * @param {Uint8Array} original - The original PNG.
   * @returns {Promise<{ inside: boolean; outside: number }>} Whether any inside the field differ, and how many outside it.
   */
  difference = async (copy: Uint8Array, original: Uint8Array): Promise<{ inside: boolean; outside: number }> => {
    const [after, before] = await Promise.all([decodePng(copy), decodePng(original)]),
      differs = Array.from({ length: WIDTH * HEIGHT }, (_pixel, pixel) => pixel).filter((pixel) =>
        after.pixels.subarray(pixel * RGBA, pixel * RGBA + RGBA).some((byte, channel) => byte !== before.pixels[pixel * RGBA + channel]),
      );
    return { inside: differs.some((pixel) => inPhone(pixel)), outside: differs.filter((pixel) => !inPhone(pixel)).length };
  },
  /**
   * Renders a build's guide over the example's screenshots in a fresh store.
   * @param {Build} build - The build.
   * @param {Uint8Array} [shot] - Every screenshot's bytes; default the noise PNG.
   * @returns {Promise<Rendered>} A look at the copies.
   */
  renderGuide = async (build: Build, shot?: Uint8Array): Promise<Rendered> => {
    const root = await tempDir(),
      store = folderStore(root),
      original = shot ?? (await noise()),
      copied = async (name: string): Promise<Uint8Array> => {
        const bytes = await readFile(path.join(root, "renders", "add-customer", `${name}.png`));
        return bytes;
      };
    await Promise.all(
      SCREENS.map(async (name) => {
        await store.put(`add-customer/${name}.png`, original);
      }),
    );
    await guide().render(build, "md", store);
    return {
      changed: async (name) => difference(await copied(name), original),
      untouched: async (names) => {
        const same = await Promise.all(names.map(async (name) => Buffer.from(await copied(name)).equals(original)));
        return same;
      },
    };
  };

export { phoneBlurred, renderGuide };
