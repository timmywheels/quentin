/**
 * The stage pass: puts the brand around a phone. The film's title sits in the "title"
 * style's box, the brand's logo just above it, and the phone's screen gets rounded corners
 * from a mask, so the footage reads as a phone rather than a rectangle.
 */
import type { AssetRef, Rect, Size } from "#formats/timeline";
import type { Overlay, TextStyle } from "#formats/composition";
import type { Pass, PassContext, Store } from "#contracts/plugins";
import { encodePng } from "#core/png";
import { film } from "#passes/look";
import { imageSize } from "#passes/logo";
import { roundedMask } from "#core/paint";
import { screenRadius } from "#passes/phone-device";

/** A text style that says where its text sits. */
type Placed = TextStyle & { box: Rect };

/*
 * A little larger than the web films' header logo (60), as the stage's type is larger: it
 * signs the film, the title names it. A logo on a plate needs the height for its padding.
 */
const LOGO_GAP = 36,
  LOGO_HEIGHT = 80,
  START = 0,
  VERSION = 2,
  /**
   * Where the logo goes: just above the title, at the title's left, keeping the logo's shape.
   * @param {Size} logo - The logo's size.
   * @param {Rect} title - The title's box.
   * @returns {Rect} The logo's rect on the canvas.
   */
  logoRect = (logo: Size, title: Rect): Rect => {
    const width = Math.min(title.width, Math.round((LOGO_HEIGHT * logo.width) / logo.height)),
      height = Math.round((width * logo.height) / logo.width);
    return { height, left: title.left, top: Math.max(START, title.top - LOGO_GAP - height), width };
  },
  /**
   * The logo overlay for the whole film, when the brand has a logo.
   * @param {PassContext} context - The build's context: the brand and the store its logo is in.
   * @param {Placed} title - The title's style.
   * @param {number} duration - The film's length.
   * @returns {Promise<Overlay[]>} The logo, or nothing.
   */
  logoOverlay = async (context: PassContext, title: Placed, duration: number): Promise<Overlay[]> => {
    const { logo } = context.brand;
    if (!logo) {
      context.log(`stage: ${context.brand.name} has no logo, so the stage shows the title alone.`);
      return [];
    }
    return [{ asset: logo, at: START, duration, kind: "image", rect: logoRect(imageSize(await context.store.get(logo), logo.path), title.box) }];
  },
  /**
   * Stores a grey mask the size of the footage, white inside rounded corners.
   * @param {Store} store - Where it is kept.
   * @param {Size} size - The footage's size on the canvas.
   * @returns {Promise<AssetRef>} The stored mask.
   */
  storeMask = async (store: Store, size: Size): Promise<AssetRef> => {
    const radius = screenRadius(size),
      pixels = roundedMask(size, { corners: "all", radius }),
      png = await encodePng({ format: "grey", height: size.height, pixels, width: size.width });
    return store.put(`stage/mask-${String(size.width)}x${String(size.height)}.png`, png);
  },
  /**
   * The "title" style, which says where the stage's text goes.
   * @param {Record<string, TextStyle>} styles - The composition's styles.
   * @returns {Placed} The style, with its box.
   */
  titleStyle = (styles: Readonly<Record<string, TextStyle>>): Placed => {
    const { title } = styles;
    if (!title?.box) {
      throw new Error('The stage pass needs a "title" style with a box: use the phoneStage preset, or add one.');
    }
    return { ...title, box: title.box };
  },
  /**
   * The stage pass: adds the logo and the title beside the footage, and rounds its corners.
   * @param {{ title?: string }} [options] - `title`: the words beside the phone; default the scenario's title, else the timeline's goal.
   * @returns {Pass} The pass.
   */
  stage = (options: { title?: string } = {}): Pass => ({
    name: "stage",
    run: async (build, context) => {
      const { composition } = film(build),
        { footage } = composition,
        title = titleStyle(composition.styles),
        logo = await logoOverlay(context, title, composition.duration),
        mask = await storeMask(context.store, footage.rect),
        text: Overlay = { at: START, duration: composition.duration, kind: "text", rect: title.box, style: "title", text: options.title ?? build.timeline.title ?? build.timeline.goal };
      return { ...build, composition: { ...composition, footage: { ...footage, mask }, overlays: [...composition.overlays, ...logo, text] } };
    },
    settings: options,
    uses: ["brand.logo"],
    version: VERSION,
  });

export { stage };
