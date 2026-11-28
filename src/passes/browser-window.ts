/**
 * The browser window pass: frames a browser recording as a window on a backdrop, the way a
 * polished product video does. The footage keeps its place and gains rounded bottom corners
 * (a mask); above it sits a title bar with the three window buttons and an address bar
 * showing where the page is, and the window casts a soft shadow on a colour or a gradient.
 *
 * The bar, the shadow and the background are one PNG under the footage (`backdrop`), so the
 * camera, which zooms only the footage, zooms the page inside the window and leaves the bar
 * still, and the cursor and highlights stay on the page. The address is text over the bar.
 * The preset leaves room for the bar above the footage: see `windowFrame`.
 *
 * Above the window there can be a header: the brand's logo at its left and the film's title
 * against its right, both still for the whole film like the bar.
 */
import type { AssetRef, Rect } from "#formats/timeline";
import type { Build, ContextPart, Pass, PassContext, Store } from "#contracts/plugins";
import type { Canvas, Overlay, TextStyle } from "#formats/composition";
import { STYLE, addressOverlays, addressStyle, addresses } from "#passes/window-address";
import { brandLogo, logoRect } from "#passes/logo";
import { chromeOf, drawWindow, headerOf, scaled } from "#passes/window-chrome";
import type { Background } from "#passes/window-chrome";
import { film } from "#passes/look";
import { firstShownFrom } from "#core/clock";
import { hashBytes } from "#core/hash";

/** How the window looks. */
interface WindowOptions {
  /** The canvas around the window: one colour, or two for a soft diagonal gradient from top left. Default a light grey gradient. */
  background?: Background;
  /**
   * Shown in the address bar in place of the host the run was recorded on: the product's
   * real address when the film was made against a copy on this machine.
   */
  host?: string;
  /** Shows the brand's logo above the window, at its left. The preset leaves room for it. */
  logo?: boolean;
  /**
   * Shows the film's title above the window, against its right, in the "title" style: true
   * for the scenario's title (else the timeline's goal), or the words to show.
   */
  title?: boolean | string;
}

/** Where the header goes, and how long it shows. */
interface Heading {
  canvas: Canvas;
  duration: number;
  header: Rect;
}

const HALF = 2,
  HASH_LENGTH = 16,
  /** A line of text is about this many of its size tall: the title's box is centred on the header by it. */
  LINE = 1.2,
  START = 0,
  /** The title's size at 1080 high, when the composition has no "title" style; and the room kept between it and the logo. */
  TITLE = { colour: "#141414", gap: 32, size: 36 },
  TITLE_STYLE = "title",
  VERSION = 2,
  /**
   * Whether a window shows a header above it.
   * @param {WindowOptions} options - The window.
   * @returns {boolean} True with a logo or a title.
   */
  hasHeader = (options: WindowOptions): boolean => options.logo === true || Boolean(options.title),
  /**
   * The brand's logo in the header, at its left and its full height, for the whole film.
   * @param {PassContext} context - The build's context: the brand.
   * @param {Heading} heading - The header and the film's length.
   * @returns {Promise<Overlay[]>} The logo, or nothing when the brand has none.
   */
  headerLogo = async (context: PassContext, heading: Heading): Promise<Overlay[]> => {
    const logo = await brandLogo(context);
    if (!logo) {
      context.log(`window: ${context.brand.name} has no logo, so the header shows none.`);
      return [];
    }
    return [{ asset: logo.asset, at: START, duration: heading.duration, kind: "image", rect: logoRect(logo.size, heading.header) }];
  },
  /**
   * Stores a PNG under a name that carries its content's hash, so two looks never share a file.
   * @param {Store} store - The store.
   * @param {string} name - The file's name, before the hash.
   * @param {Uint8Array} png - The PNG.
   * @returns {Promise<AssetRef>} The stored file.
   */
  storePng = async (store: Store, name: string, png: Uint8Array): Promise<AssetRef> => {
    const stored = await store.put(`window/${name}-${hashBytes(png).slice(START, HASH_LENGTH)}.png`, png);
    return stored;
  },
  /**
   * Where the title starts: past the logo and a gap, or at the header's left with no logo.
   * @param {Heading} heading - The header.
   * @param {Overlay[]} logo - The logo, if shown.
   * @returns {number} The title's left edge.
   */
  titleLeft = (heading: Heading, logo: readonly Overlay[]): number => {
    const [shown] = logo;
    if (shown?.kind !== "image") {
      return heading.header.left;
    }
    return shown.rect.left + shown.rect.width + scaled(heading.canvas, TITLE.gap);
  },
  /**
   * The title's style: the composition's "title" style, else dark Inter against the right.
   * @param {Readonly<Record<string, TextStyle>>} styles - The composition's styles.
   * @param {Canvas} canvas - The canvas.
   * @returns {TextStyle} The style.
   */
  titleStyle = (styles: Readonly<Record<string, TextStyle>>, canvas: Canvas): TextStyle => styles[TITLE_STYLE] ?? { align: "right", color: TITLE.colour, font: "Inter", size: scaled(canvas, TITLE.size) },
  /**
   * The title's words: the ones given, else the scenario's title, else the timeline's goal.
   * @param {Build} build - The build.
   * @param {string | true} title - The option.
   * @returns {string} The words.
   */
  titleText = (build: Build, title: string | true): string => {
    if (typeof title === "string") {
      return title;
    }
    return build.timeline.title ?? build.timeline.goal;
  },
  /**
   * The film's title in the header, against its right and clear of the logo, for the whole film.
   * @param {Build} build - The build, for the timeline's title.
   * @param {{ heading: Heading; logo: Overlay[]; options: WindowOptions; style: TextStyle }} placing - The header, the logo beside it, the window's options and the title's style.
   * @returns {Overlay[]} The title, or nothing when not asked for.
   */
  headerTitle = (build: Build, placing: { heading: Heading; logo: Overlay[]; options: WindowOptions; style: TextStyle }): Overlay[] => {
    const { heading, options, style } = placing,
      left = titleLeft(heading, placing.logo),
      height = Math.round(style.size * LINE);
    if (typeof options.title !== "string" && options.title !== true) {
      return [];
    }
    return [
      {
        at: START,
        duration: heading.duration,
        kind: "text",
        rect: { height, left, top: Math.round(heading.header.top + (heading.header.height - height) / HALF), width: heading.header.left + heading.header.width - left },
        style: TITLE_STYLE,
        text: titleText(build, options.title),
      },
    ];
  },
  /**
   * The header's overlays: the logo, then the title.
   * @param {Build} build - The build, for the timeline's title.
   * @param {PassContext} context - The build's context: the brand.
   * @param {{ heading: Heading; options: WindowOptions; style: TextStyle }} placing - The header, the window's options and the title's style.
   * @returns {Promise<Overlay[]>} The overlays.
   */
  headerOverlays = async (build: Build, context: PassContext, placing: { heading: Heading; options: WindowOptions; style: TextStyle }): Promise<Overlay[]> => {
    let logo: Overlay[] = [];
    if (placing.options.logo === true) {
      logo = await headerLogo(context, placing.heading);
    }
    return [...logo, ...headerTitle(build, { ...placing, logo })];
  },
  /**
   * The header a window shows, if any: its overlays and the title's style.
   * @param {Build} build - The build, for the timeline's title.
   * @param {PassContext} context - The build's context: the brand.
   * @param {{ heading: () => Heading; options: WindowOptions; style: TextStyle }} placing - Where the header goes (read only when there is one), the window's options and the title's style.
   * @returns {Promise<{ overlays: Overlay[]; styles: Record<string, TextStyle> }>} Nothing when the window has no header.
   */
  headed = async (build: Build, context: PassContext, placing: { heading: () => Heading; options: WindowOptions; style: TextStyle }): Promise<{ overlays: Overlay[]; styles: Record<string, TextStyle> }> => {
    if (!hasHeader(placing.options)) {
      return { overlays: [], styles: {} };
    }
    const overlays = await headerOverlays(build, context, { heading: placing.heading(), options: placing.options, style: placing.style });
    return { overlays, styles: { [TITLE_STYLE]: placing.style } };
  },
  /**
   * What the pass reads from the build's context: the brand's logo when it shows it.
   * @param {WindowOptions} options - The window.
   * @returns {ContextPart[]} The parts.
   */
  usesOf = (options: WindowOptions): ContextPart[] => {
    if (options.logo === true) {
      return ["brand.logo"];
    }
    return [];
  },
  /**
   * The browser window pass.
   * @param {WindowOptions} [options] - The background, the host the address bar shows, and the header's logo and title.
   * @returns {Pass} The pass.
   */
  browserWindow = (options: WindowOptions = {}): Pass => ({
    name: "window",
    run: async (build, context) => {
      const on = film(build),
        { canvas, duration, footage, styles } = on.composition,
        chrome = chromeOf(footage.rect, canvas),
        shownFrom = (source: number): number => Math.round(firstShownFrom(on.composition.video, source)),
        style = styles[STYLE] ?? addressStyle(canvas),
        title = titleStyle(styles, canvas),
        drawn = await drawWindow(chrome, canvas, options.background),
        [backdrop, mask] = await Promise.all([storePng(context.store, "backdrop", drawn.backdrop), storePng(context.store, "mask", drawn.mask)]),
        text = addressOverlays(addresses(build.timeline, shownFrom, options.host), { canvas, chrome, duration }, style),
        header = await headed(build, context, { heading: () => ({ canvas, duration, header: headerOf(chrome, canvas) }), options, style: title });
      return { ...build, composition: { ...on.composition, backdrop, footage: { ...footage, mask }, overlays: [...on.composition.overlays, ...text, ...header.overlays], styles: { ...styles, [STYLE]: style, ...header.styles } } };
    },
    settings: options,
    uses: usesOf(options),
    version: VERSION,
  });

export { browserWindow, hasHeader };
export { windowFrame } from "#passes/window-chrome";
export type { WindowOptions };
