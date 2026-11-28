import { cutBuild, cutFilm, overlaysOf } from "#passes/look-fixture";
import { describe, expect, it } from "vitest";
import type { Timeline } from "#formats/timeline";
import { ripple } from "#passes/ripple";
import { timeline } from "#formats/examples/add-customer";

/**
 * The example timeline with Add customer pointed at rather than clicked.
 * @returns {Timeline} The timeline.
 */
const pointing = (): Timeline => ({
  ...timeline,
  events: timeline.events.map((event) => {
    if (event.kind !== "action" || event.id !== "a1" || event.action.kind !== "click") {
      return event;
    }
    return Object.assign(structuredClone(event), { action: { kind: "point", target: event.action.target } });
  }),
});

describe(ripple, () => {
  it("spreads a 48px ring from each click as it lands, for 450ms, and none for the fields typed into", { timeout: 5000 }, async () => {
    expect.assertions(1);
    // Centred where the cursor presses: Add customer at 800 on the film, Save at 5225.
    await expect(overlaysOf(ripple())).resolves.toStrictEqual([
      { at: 800, duration: 450, kind: "ripple", rect: { height: 96, left: 1632, top: 91, width: 96 } },
      { at: 5225, duration: 450, kind: "ripple", rect: { height: 96, left: 1128, top: 722, width: 96 } },
    ]);
  });

  it("leaves out a control only pointed at: nothing was pressed", { timeout: 5000 }, async () => {
    expect.assertions(1);
    const rings = await overlaysOf(ripple(), { ...cutBuild, timeline: pointing() });
    expect(rings.map((overlay) => overlay.at)).toStrictEqual([5225]);
  });

  it("ends a ring with the film when a click lands at its very end", { timeout: 5000 }, async () => {
    expect.assertions(1);
    const rings = await overlaysOf(ripple(), { ...cutBuild, composition: { ...cutFilm, duration: 5400 } });
    expect(rings.at(-1)).toMatchObject({ at: 5225, duration: 175 });
  });

  it("takes no options", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(ripple().settings).toStrictEqual({});
  });
});
