import type { Brand, Preset, Store } from "#contracts/plugins";
import type { Composition, Overlay } from "#formats/composition";
import { captionClear, cutBuild, filmed, onBench, runPass } from "#passes/look-fixture";
import { describe, expect, it } from "vitest";
import { script, timeline } from "#formats/examples/add-customer";
import type { Timeline } from "#formats/timeline";
import { browserWindow } from "#passes/browser-window";
import { build as buildFilm } from "#core/build";
import { encodePng } from "#core/png";
import { plain } from "#presets/plain";

/** An address overlay as the test reads it: when it shows, and what it says. */
type Shown = [number, number, string];

/**
 * The example timeline opened at another URL, with the form's screens at another path.
 * @param {string} url - Where it opened.
 * @param {string} where - The form's path.
 * @returns {Timeline} The timeline.
 */
const opened = (url: string, where: string): Timeline => ({
    ...timeline,
    events: timeline.events.map((event) => {
      if (event.kind !== "open") {
        return event;
      }
      return { ...event, url };
    }),
    screens: Object.fromEntries(
      Object.entries(timeline.screens).map(([id, screen]) => {
        if (screen.where === "/customers") {
          return [id, screen];
        }
        return [id, { ...screen, where }];
      }),
    ),
  }),
  /**
   * The addresses a film shows: each address overlay's start, end and text.
   * @param {Composition} made - The composition.
   * @returns {Shown[]} One entry per address.
   */
  addressesOf = (made: Composition): Shown[] =>
    made.overlays
      .filter((overlay): overlay is Extract<Overlay, { kind: "text" }> => overlay.kind === "text" && overlay.style === "address")
      .map((overlay) => [overlay.at, overlay.at + overlay.duration, overlay.text]),
  /**
   * The example brand, with a 400×100 logo in the store when asked.
   * @param {Store} store - The store.
   * @param {boolean} withLogo - Whether it has a logo.
   * @returns {Promise<Brand>} The brand.
   */
  brandOf = async (store: Store, withLogo: boolean): Promise<Brand> => {
    if (!withLogo) {
      return { name: "Example" };
    }
    return { logo: await store.put("brand/logo.png", await encodePng({ format: "rgba", height: 100, pixels: new Uint8Array(160_000), width: 400 })), name: "Example" };
  },
  /**
   * Films the example with a preset, the brand carrying a 400×100 logo when asked.
   * @param {Preset} preset - The preset.
   * @param {boolean} withLogo - Whether the brand has a logo.
   * @returns {Promise<{ logged: string[]; made: Composition }>} The composition and what was logged.
   */
  branded = async (preset: Preset, withLogo: boolean): Promise<{ logged: string[]; made: Composition }> => {
    const filmedOn = await onBench(async ({ context, logged }) => {
      const brand = await brandOf(context.store, withLogo),
        built = await buildFilm({ context: { ...context, brand }, passes: preset.passes, script, timeline });
      if (!built.composition) {
        throw new Error("No composition.");
      }
      return { logged, made: built.composition };
    });
    return filmedOn;
  },
  /**
   * The plain window preset with a title in its window but no room left for it.
   * @returns {Preset} The preset.
   */
  cramped = (): Preset => {
    const preset = plain({ window: {} });
    return {
      ...preset,
      passes: preset.passes.map((pass) => {
        if (pass.name !== "window") {
          return pass;
        }
        return browserWindow({ title: true });
      }),
    };
  };

describe(browserWindow, () => {
  it("puts the footage in a window on a backdrop, its bottom corners rounded, the captions clear of it", { timeout: 20_000 }, async () => {
    expect.hasAssertions();
    const made = await filmed(plain({ window: {} }));
    expect(made.footage.rect).toStrictEqual({ height: 818, left: 306, top: 86, width: 1309 });
    expect([made.backdrop?.path.startsWith("window/backdrop-"), made.footage.mask?.path.startsWith("window/mask-")]).toStrictEqual([true, true]);
    expect(made.styles.address).toStrictEqual({ color: "#4A4A4A", font: "Inter", size: 15 });
    expect([captionClear(made)]).toStrictEqual([true]);
  });

  it("shows the page's host and path in the address bar, changing once the click that went to a new page has settled", { timeout: 20_000 }, async () => {
    expect.assertions(1);
    const made = await filmed(plain({ window: {} }));
    expect(addressesOf(made)).toStrictEqual([
      [0, 3380, "localhost:3000/customers"],
      [3380, 10_180, "localhost:3000/customers/new"],
    ]);
  });

  it("shows the host it is given in place of the recorded one, and never a query", { timeout: 20_000 }, async () => {
    expect.assertions(1);
    const made = await filmed(plain({ window: { host: "app.example.com" } }), opened("http://localhost:3000/customers?token=secret#top", "/customers/new"));
    expect(addressesOf(made).map((shown) => shown[2])).toStrictEqual(["app.example.com/customers", "app.example.com/customers/new"]);
  });

  it("shortens an address longer than its pill in the middle, keeping the host and the page", { timeout: 20_000 }, async () => {
    expect.assertions(1);
    const long = `/customers/${"x".repeat(100)}/edit`,
      made = await filmed(plain({ window: {} }), opened("http://localhost:3000/customers", long)),
      [, shortened] = addressesOf(made);
    expect(shortened?.[2]).toMatch(/^localhost:3000\/customers\/x+…x+\/edit$/u);
  });

  it("asks for room above the footage when the preset left none", { timeout: 5000 }, async () => {
    expect.assertions(1);
    await expect(runPass(browserWindow(), cutBuild)).rejects.toThrow("The browser window needs room above the footage for its title bar");
  });

  it("is keyed by its options", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(browserWindow({ background: "#C7D2FE" }).settings).toStrictEqual({ background: "#C7D2FE" });
  });
});

describe("browserWindow's header", () => {
  it("puts the brand's logo above the window at its left and the title against its right, moving the window down to make room", { timeout: 20_000 }, async () => {
    expect.hasAssertions();
    const { made } = await branded(plain({ window: { logo: true, title: true } }), true);
    expect(made.footage.rect).toStrictEqual({ height: 736, left: 371, top: 168, width: 1178 });
    // The header is drawn last: the logo, then the title.
    expect(made.overlays.slice(-2)).toMatchObject([
      { asset: { path: "brand/logo.png" }, at: 0, duration: 10_180, kind: "image", rect: { height: 60, left: 371, top: 40, width: 240 } },
      { at: 0, duration: 10_180, kind: "text", rect: { height: 42, left: 643, top: 49, width: 906 }, style: "title", text: "Add a customer" },
    ]);
    // The caption's font, a little smaller, dark like the caption on its box would be lost on the canvas.
    expect(made.styles.title).toStrictEqual({ align: "right", color: "#141414", font: "Inter", size: 35 });
    expect([captionClear(made)]).toStrictEqual([true]);
  });

  it("shows the words it is given as the title, from the header's left when there is no logo", { timeout: 20_000 }, async () => {
    expect.assertions(1);
    const made = await filmed(plain({ window: { title: "Adding customers" } }));
    expect(made.overlays.at(-1)).toStrictEqual({ at: 0, duration: 10_180, kind: "text", rect: { height: 42, left: 371, top: 49, width: 1178 }, style: "title", text: "Adding customers" });
  });

  it("says so and shows no logo when the brand has none", { timeout: 20_000 }, async () => {
    expect.assertions(2);
    const { logged, made } = await branded(plain({ window: { logo: true } }), false);
    expect(made.overlays.map((overlay) => overlay.kind)).not.toContain("image");
    expect(logged).toContain("window: Example has no logo, so the header shows none.");
  });

  it("asks for room above the window when the preset left none for the header", { timeout: 20_000 }, async () => {
    expect.assertions(1);
    await expect(filmed(cramped())).rejects.toThrow(
      "The browser window's header needs room above the window",
    );
  });

  it("reads the brand's logo only when it shows it", { timeout: 1000 }, () => {
    expect.assertions(2);
    expect(browserWindow({ logo: true }).uses).toStrictEqual(["brand.logo"]);
    expect(browserWindow({ title: true }).uses).toStrictEqual([]);
  });
});
