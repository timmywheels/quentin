import type { ActionEvent, Timeline } from "#formats/timeline";
import type { Brand, Build, PassContext } from "#contracts/plugins";
import { describe, expect, it } from "vitest";
import { composition as example, script, timeline } from "#formats/examples/add-customer";
import { mkdtemp, rm } from "node:fs/promises";
import { checkComposition } from "#formats/validate";
import { cut } from "#passes/cut";
import { folderStore } from "#core/store";
import { hashJson } from "#core/hash";
import { tmpdir } from "node:os";

const options: Parameters<typeof cut>[0] = { canvas: example.canvas, styles: example.styles },
  plainBrand: Brand = { name: "Example" },
  /* A click that failed and a wait, both in the thinking time between a1 and a2. */
  failed: ActionEvent = {
    action: { kind: "click", target: { name: "Add customer", role: "button" } },
    before: "list",
    by: { kind: "script" },
    end: 2700,
    error: "Not clickable",
    id: "x1",
    kind: "action",
    ok: false,
    start: 2400,
    why: "open the form again",
  },
  waited: ActionEvent = { ...failed, action: { kind: "wait", ms: 100 }, end: 2800, id: "w1", ok: true, start: 2700 },
  withMishaps: Timeline = { ...timeline, events: timeline.events.toSpliced(2, 0, failed, waited) },
  /**
   * Runs the cut on a build the way the build loop would, with a store in a folder of its own.
   * @param {Build} build - The timeline and, maybe, a script.
   * @param {Parameters<typeof cut>[0]} given - The cut's options.
   * @param {Brand} brand - The brand.
   * @returns {Promise<NonNullable<Build["composition"]>>} The composition it made.
   */
  compose = async (build: Build, given = options, brand = plainBrand): Promise<NonNullable<Build["composition"]>> => {
    const folder = await mkdtemp(`${tmpdir()}/quentin-cut-`),
      context: PassContext = {
        audience: "external",
        brand,
        log: (message) => {
          process.stdout.write(`${message}\n`);
        },
        store: folderStore(folder),
      };
    try {
      const { composition } = await cut(given).run(build, context);
      if (!composition) {
        throw new Error("The cut made no composition.");
      }
      return composition;
    } finally {
      await rm(folder, { force: true, recursive: true });
    }
  };

describe("cut on the add-customer example", () => {
  it("keeps a lead-in, each action from just before it starts, and a tail, dropping the thinking between", async () => {
    expect.assertions(1);
    const { video } = await compose({ timeline });
    // A1 ends at 2300 and a2's lead starts at 2850; a3's at 4350 after a2 ends at 4200; a4's at 6550 after 6100.
    expect(video).toStrictEqual([
      { at: 0, from: 700, to: 2300 },
      { at: 1600, from: 2850, to: 3100 },
      { at: 1850, from: 3100, rate: 2, to: 4200 },
      { at: 2400, from: 4350, to: 4600 },
      { at: 2650, from: 4600, rate: 2, to: 6100 },
      { at: 3400, from: 6550, to: 9100 },
    ]);
  }, 5000);

  it("holds the picture before each action while its line is said, so the action starts 300ms before the line ends", async () => {
    expect.assertions(2);
    const { duration, video } = await compose({ script, timeline });
    expect(video).toStrictEqual([
      { at: 0, from: 700, to: 1380 },
      /*
       * The opening line and a breath run to 1030; a1's 1850ms line starts then, so a1 (at 1500)
       * waits until 2580. A hold sits at the frame it shows, from just before its action, and
       * the footage plays on from there.
       */
      { at: 680, duration: 1780, hold: 1380 },
      { at: 2460, from: 1380, to: 2300 },
      { at: 3380, from: 2850, to: 2980 },
      // A2's line waits for a1 to play out (3380), so the typing starts at 5380.
      { at: 3510, duration: 1750, hold: 2980 },
      { at: 5260, from: 2980, to: 3100 },
      { at: 5380, from: 3100, rate: 2, to: 4200 },
      { at: 5930, from: 4350, to: 4600 },
      { at: 6180, from: 4600, rate: 2, to: 6100 },
      { at: 6930, from: 6550, to: 6680 },
      { at: 7060, duration: 450, hold: 6680 },
      { at: 7510, from: 6680, to: 9100 },
      // The closing line ends with the footage; the film keeps a breath on the last frame.
      { at: 9930, duration: 250, hold: 9100 },
    ]);
    expect(duration).toBe(10_180);
  }, 5000);

});

describe("cut places the add-customer script", () => {
  it("puts each line's caption and voice where the line starts, ahead of its action", async () => {
    expect.assertions(2);
    const { audio, captions } = await compose({ script, timeline });
    expect(captions.map(({ at, duration, style }) => ({ at, duration, style }))).toStrictEqual([
      { at: 0, duration: 780, style: "caption" },
      { at: 1030, duration: 1850, style: "caption" },
      { at: 3380, duration: 2300, style: "caption" },
      { at: 6930, duration: 1000, style: "caption" },
      { at: 8930, duration: 1000, style: "caption" },
    ]);
    expect(audio).toStrictEqual(script.lines.map((line, index) => ({ asset: line.audio?.asset, at: captions[index]?.at, kind: "voice" })));
  }, 5000);

  it("makes a chapter for each line on an action, titled by what the action was for", async () => {
    expect.assertions(1);
    const { chapters } = await compose({ script, timeline });
    expect(chapters).toStrictEqual([
      { at: 1030, title: "Open the form for a new customer" },
      { at: 3380, title: "Enter his name" },
      { at: 6930, title: "Save the new customer" },
    ]);
  }, 5000);

  it("fits the footage to the canvas, starts the cursor and overlays empty, and records its sources", async () => {
    expect.assertions(4);
    const made = await compose({ script, timeline });
    expect(made.footage).toStrictEqual({ asset: timeline.footage, rect: { height: 1080, left: 96, top: 0, width: 1728 } });
    expect([made.cursor, made.overlays]).toStrictEqual([[], []]);
    expect(made.source).toStrictEqual({
      script: { path: "script.json", sha256: hashJson(script) },
      timeline: { path: "timeline.json", sha256: hashJson(timeline) },
    });
    expect(checkComposition(made)).toStrictEqual([]);
  }, 5000);
});

describe(cut, () => {
  it("drops failed actions and waits like thinking time", async () => {
    expect.assertions(2);
    const plain = await compose({ timeline }),
      mishaps = await compose({ timeline: withMishaps });
    expect(mishaps.video).toStrictEqual(plain.video);
    expect(checkComposition(mishaps)).toStrictEqual([]);
  }, 5000);

  it("ends the tail where the recording stopped, so no clip plays footage that isn't there", async () => {
    expect.assertions(2);
    const made = await compose({ script, timeline: { ...timeline, end: 8000 } }),
      ends = made.video.filter((clip) => "to" in clip).map((clip) => clip.to);
    expect(Math.max(...ends)).toBe(8000);
    expect(checkComposition(made)).toStrictEqual([]);
  }, 5000);

  it("starts a line on a failed action when the film resumes", async () => {
    expect.assertions(1);
    const onFailed: typeof script = { ...script, lines: [{ anchor: { action: "x1" }, text: "That didn't work." }] },
      { captions } = await compose({ script: onFailed, timeline: withMishaps });
    expect(captions).toStrictEqual([{ at: 1600, duration: 2200, style: "caption", text: "That didn't work." }]);
  }, 5000);

  it("gives an unvoiced line time to read: about a third of a second a word, never under 2.2s", async () => {
    expect.assertions(1);
    const long = "Name and phone number are all you need to add a customer, and the email can always wait for later.",
      unvoiced: typeof script = { ...script, lines: [{ anchor: "open", text: "Hi." }, { anchor: { action: "a1" }, text: long }] },
      { captions } = await compose({ script: unvoiced, timeline });
    expect(captions.map(({ at, duration }) => ({ at, duration }))).toStrictEqual([
      { at: 0, duration: 2200 },
      { at: 2450, duration: 20 * 330 },
    ]);
  }, 5000);

});

describe("cut options", () => {
  it("plays long typing at the rate asked for, and fills a frame of the footage's shape exactly", async () => {
    expect.assertions(2);
    const frame = { height: 600, left: 100, top: 50, width: 960 },
      made = await compose({ timeline }, { ...options, frame, typingRate: 4 });
    expect(made.video.filter((clip) => "rate" in clip)).toStrictEqual([
      { at: 1850, from: 3100, rate: 4, to: 4200 },
      { at: 2375, from: 4600, rate: 4, to: 6100 },
    ]);
    expect(made.footage.rect).toStrictEqual(frame);
  }, 5000);

  it("fits the footage into a frame of another shape, keeping the viewport's shape, centred", async () => {
    expect.assertions(1);
    const made = await compose({ timeline }, { ...options, frame: { height: 600, left: 100, top: 50, width: 1200 } });
    expect(made.footage.rect).toStrictEqual({ height: 600, left: 220, top: 50, width: 960 });
  }, 5000);

  it("carries the brand's fonts, and leaves fonts out when the brand has none", async () => {
    expect.assertions(2);
    const fonts = [{ path: "brand/inter.ttf", sha256: "f0" }],
      branded = await compose({ timeline }, options, { fonts, name: "Example" }),
      bare = await compose({ timeline }, options, { fonts: [], name: "Example" });
    expect(branded.fonts).toStrictEqual(fonts);
    expect(Object.keys(bare)).not.toContain("fonts");
  }, 5000);

  it("is keyed by its options", () => {
    expect.assertions(1);
    expect(cut({ ...options, typingRate: 3 }).settings).toStrictEqual({ ...options, typingRate: 3 });
  }, 1000);

  it("without a script, cuts the footage alone and records only the timeline", async () => {
    expect.assertions(2);
    const made = await compose({ timeline });
    expect([made.captions, made.audio, made.chapters]).toStrictEqual([[], [], []]);
    expect(made.source).toStrictEqual({ timeline: { path: "timeline.json", sha256: hashJson(timeline) } });
  }, 5000);
});

describe("cut refuses", () => {
  it("a timeline with no footage", async () => {
    expect.assertions(1);
    const { footage: _gone, ...bare } = timeline;
    await expect(compose({ timeline: bare })).rejects.toThrow('Timeline "add-customer" has no footage to cut.');
  }, 5000);

  it("a timeline where no action worked", async () => {
    expect.assertions(1);
    const events = timeline.events.map((event) => ({ ...event, ok: false }));
    await expect(compose({ timeline: { ...timeline, events } })).rejects.toThrow("has no action that worked");
  }, 5000);

  it("a line on an action the timeline doesn't have", async () => {
    expect.assertions(1);
    const stray: typeof script = { ...script, lines: [{ anchor: { action: "a9" }, text: "Gone." }] };
    await expect(compose({ script: stray, timeline })).rejects.toThrow(`The line "Gone." starts on action "a9", which isn't in the timeline.`);
  }, 5000);

  it("styles without a caption, and a typing rate that isn't above 0", () => {
    expect.assertions(2);
    expect(() => cut({ ...options, styles: {} })).toThrow('The cut needs a "caption" style');
    expect(() => cut({ ...options, typingRate: 0 })).toThrow("The typing rate must be above 0; it is 0.");
  }, 5000);
});
