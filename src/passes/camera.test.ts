import type { ActionEvent, Timeline } from "#formats/timeline";
import { cutFilm, overlaysOf } from "#passes/look-fixture";
import { describe, expect, it } from "vitest";
import { camera } from "#passes/camera";
import { timeline } from "#formats/examples/add-customer";

/**
 * Two fields typed into on one screen, at a spot in the viewport.
 * @param {number} left - The fields' left edge, in viewport pixels.
 * @param {number} top - The first field's top edge.
 * @returns {Timeline} The timeline.
 */
const typedAt = (left: number, top: number): Timeline => {
    const field = (id: string, start: number, fieldTop: number): ActionEvent => ({
      action: { kind: "type", target: { name: id, role: "textbox" }, text: "Omar" },
      before: "form",
      by: { kind: "script" },
      end: start + 500,
      id,
      kind: "action",
      ok: true,
      rect: { height: 40, left, top: fieldTop, width: 100 },
      start,
      why: "fill in a field",
    });
    return { ...timeline, events: [field("f1", 3000, top), field("f2", 3600, top + 50)] };
  },
  /* Pointing at a field just above the ones typed into by `typedAt(400, 300)`, on the same screen. */
  pointAt: ActionEvent = {
    action: { kind: "point", target: { name: "Name", role: "textbox" } },
    before: "form",
    by: { kind: "script" },
    end: 2600,
    id: "p1",
    kind: "action",
    ok: true,
    rect: { height: 40, left: 400, top: 250, width: 100 },
    start: 2500,
    why: "show where the name goes",
  },
  /* Pointing, between Name and Phone, at a control far below them: outside Name's view at 3×. */
  pointAway: ActionEvent = { ...pointAt, before: "named", end: 4400, id: "p2", rect: { height: 53, left: 400, top: 620, width: 144 }, start: 4300 },
  scroll: ActionEvent = {
    action: { kind: "scroll", pixels: 400 },
    before: "named",
    by: { kind: "script" },
    end: 4300,
    id: "s1",
    kind: "action",
    ok: true,
    start: 4250,
    why: "see the rest of the form",
  };

describe(camera, () => {
  it("frames the form while it is filled in, at the most zoom, and not the lone click before it", { timeout: 5000 }, async () => {
    expect.assertions(1);
    // Name, Phone and Save sit within 1080×675 (the 1728×1080 footage over 1.6) once padded.
    await expect(overlaysOf(camera())).resolves.toStrictEqual([
      { at: 2100, duration: 3925, kind: "camera", rect: { height: 675, left: 420, top: 193, width: 1080 } },
    ]);
  });

  it("splits a group that no longer fits the zoom, still zooms on a lone field, and holds on the first until the second to pan across", { timeout: 5000 }, async () => {
    expect.assertions(1);
    // At 3× the smallest view is 576×360: each 576-wide field alone, padded, is wider still.
    // Both are on the form, so the camera holds on Name until Phone's camera starts, never zooming out between.
    await expect(overlaysOf(camera({ zoom: 3 }))).resolves.toStrictEqual([
      { at: 2100, duration: 1225, kind: "camera", rect: { height: 420, left: 624, top: 81, width: 672 } },
      { at: 3325, duration: 750, kind: "camera", rect: { height: 420, left: 624, top: 177, width: 672 } },
    ]);
  });


  it("starts a new group after a scroll", { timeout: 5000 }, async () => {
    expect.assertions(1);
    const scrolled = { ...timeline, events: timeline.events.toSpliced(3, 0, scroll) },
      cameras = await overlaysOf(camera(), { composition: cutFilm, timeline: scrolled });
    expect(cameras.map((overlay) => overlay.at)).toStrictEqual([2100, 3325]);
  });

  it("doesn't frame a click with the fields of the dialog it opens at the same address", { timeout: 5000 }, async () => {
    expect.assertions(1);
    const screens = Object.fromEntries(Object.entries(timeline.screens).map(([id, screen]) => [id, { ...screen, where: "/customers" }])),
      onePage: Timeline = { ...timeline, screens },
      cameras = await overlaysOf(camera({ zoom: 1.2 }), { composition: cutFilm, timeline: onePage });
    // At 1.2× the click and the fields would fit one view; the click stays alone all the same.
    expect(cameras.map((overlay) => overlay.at)).toStrictEqual([2100]);
  });

  it("keeps the camera inside the footage's frame, at its right and bottom edges", { timeout: 5000 }, async () => {
    expect.assertions(1);
    const film = { ...cutFilm, video: [{ at: 0, from: 0, to: 9100 }] };
    // The frame runs from 96 to 1824 across: the camera's right edge stops there.
    await expect(overlaysOf(camera(), { composition: film, timeline: typedAt(1300, 800) })).resolves.toStrictEqual([
      { at: 3000, duration: 1100, kind: "camera", rect: { height: 675, left: 744, top: 405, width: 1080 } },
    ]);
  });

  it("asks for the cut first", { timeout: 5000 }, async () => {
    expect.assertions(1);
    await expect(overlaysOf(camera(), { timeline })).rejects.toThrow("Run the cut pass first.");
  });
});

describe("camera on a held film", () => {
  it("moves in as the picture holds before the first action, while its line is said, not once the work starts", { timeout: 5000 }, async () => {
    expect.assertions(1);
    const film = {
      ...cutFilm,
      video: [
        { at: 0, from: 2000, to: 2880 },
        { at: 880, duration: 1500, hold: 2880 },
        { at: 2380, from: 2880, to: 5000 },
      ],
    };
    // The hold shows a frame from just before f1, which plays at 2500; f2 ends at 4100, which plays at 3600.
    await expect(overlaysOf(camera(), { composition: film, timeline: typedAt(1300, 800) })).resolves.toMatchObject([{ at: 880, duration: 2720 }]);
  });
});

describe("camera on a frame of its own", () => {
  it("shapes the camera like a footage frame that doesn't fill the canvas, and keeps it inside at the top left", { timeout: 5000 }, async () => {
    expect.assertions(1);
    const frame = { height: 600, left: 400, top: 200, width: 960 },
      film = { ...cutFilm, footage: { ...cutFilm.footage, rect: frame }, video: [{ at: 0, from: 0, to: 9100 }] };
    await expect(overlaysOf(camera(), { composition: film, timeline: typedAt(0, 0) })).resolves.toStrictEqual([
      { at: 3000, duration: 1100, kind: "camera", rect: { height: 375, left: 400, top: 200, width: 600 } },
    ]);
  });

  it("is keyed by its options", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(camera({ zoom: 2 }).settings).toStrictEqual({ zoom: 2 });
  });
});

describe("camera: pointing", () => {
  it("frames a control pointed at with the fields typed into after it, and leaves a lone point alone", { timeout: 5000 }, async () => {
    expect.assertions(2);
    const typed = typedAt(400, 300);
    await expect(overlaysOf(camera(), { composition: cutFilm, timeline: { ...typed, events: [pointAt] } })).resolves.toStrictEqual([]);
    await expect(overlaysOf(camera(), { composition: cutFilm, timeline: { ...typed, events: [pointAt, ...typed.events] } })).resolves.toHaveLength(1);
  });
});

describe("camera's holds", () => {
  it("zooms out between two groups when something in between happens outside the view", { timeout: 5000 }, async () => {
    expect.assertions(1);
    const pointed = { ...timeline, events: timeline.events.toSpliced(3, 0, pointAway) },
      cameras = await overlaysOf(camera({ zoom: 3 }), { composition: cutFilm, timeline: pointed });
    // The point, far below Name, is outside Name's view: the camera lets go of Name first.
    expect(cameras[0]).toMatchObject({ at: 2100, duration: 1100 });
  });
});
