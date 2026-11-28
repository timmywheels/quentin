import { describe, expect, it } from "vitest";
import type { AssetRef } from "#formats/timeline";
import type { Composition } from "#formats/composition";
import type { Plan } from "#renderers/types";
import { composition as example } from "#formats/examples/add-customer";
import { filterGraph } from "#renderers/graph";

const logo: AssetRef = { path: "brand/logo.png", sha256: "0".repeat(64) },
  everything: Composition = {
    ...example,
    overlays: [
      ...example.overlays,
      { at: 2650, duration: 1425, kind: "redact", rect: { height: 53, left: 576, top: 386, width: 576 } },
      { asset: logo, at: 0, duration: 7525, kind: "image", rect: { height: 64, left: 40, top: 40, width: 160 } },
      { at: 0, duration: 7525, kind: "text", rect: { height: 60, left: 240, top: 20, width: 800 }, style: "caption", text: "Customers" },
    ],
  },
  /**
   * A render of a composition, with the store at /store and the work files in /work.
   * @param {Composition} composition - The composition.
   * @param {Plan["format"]} format - The output format.
   * @returns {Plan} The plan.
   */
  plan = (composition: Composition, format: Plan["format"]): Plan => ({ composition, format, path: (asset) => `/store/${asset.path}`, work: "/work" }),
  /**
   * What the graph does after the footage is cut, in order: each statement's first filter.
   * @param {string} graph - The filter graph.
   * @returns {string[]} One filter name per statement.
   */
  layers = (graph: string): string[] =>
    graph
      .split(";")
      .slice(graph.split(";").findIndex((statement) => statement.endsWith("[film]")) + 1)
      .map((statement) => /^(?:\[[^\]]+\])*(?<filter>[a-z]+)/u.exec(statement)?.groups?.filter ?? statement);

describe(filterGraph, () => {
  it("stacks the footage layer (laid footage, redaction, highlight, cursors) under the camera, and the chrome (canvas, image, text, captions) over it", { timeout: 1000 }, () => {
    expect.assertions(1);
    const { graph } = filterGraph(plan(everything, "mp4"));
    expect(layers(graph).join(" ")).toBe(
      [
        "scale",
        "split crop overlay",
        "format overlay",
        "format overlay format overlay",
        "crop",
        "color null overlay",
        "scale overlay",
        "ass",
        "ass",
        "pad",
        "adelay adelay adelay adelay adelay amix",
      ].join(" "),
    );
  });

  it("lays a backdrop over the canvas, under the footage, and fades each highlight in from its own image", { timeout: 1000 }, () => {
    expect.assertions(2);
    const backdrop: AssetRef = { path: "window/backdrop.png", sha256: "0".repeat(64) },
      { graph, inputs } = filterGraph(plan({ ...everything, backdrop }, "mp4")),
      index = inputs.findIndex((input) => input.role === "backdrop");
    expect(graph).toContain(`[${String(index)}:v]scale=1920:1080,format=rgba`);
    expect(graph).toContain(`[${String(index + 1)}:v]format=rgba,loop=loop=18:size=1`);
  });

  it("spreads each ripple from its own ring, over the highlights and under the cursor", { timeout: 1000 }, () => {
    expect.assertions(2);
    const rippled: Composition = { ...example, overlays: [...example.overlays, { at: 5225, duration: 450, kind: "ripple", rect: { height: 96, left: 1128, top: 722, width: 96 } }] },
      { graph, inputs } = filterGraph(plan(rippled, "mp4")),
      index = inputs.findIndex((input) => input.role === "ripple0");
    expect(inputs[index]?.args).toStrictEqual(["-i", "/work/ripple-0.png"]);
    expect(layers(graph).join(" ")).toContain("format overlay format overlay format overlay crop");
  });

  it("gives libass the composition's fonts folder when it brings fonts", { timeout: 1000 }, () => {
    expect.assertions(1);
    const font: AssetRef = { path: "brand/Brand-Regular.ttf", sha256: "0".repeat(64) },
      { graph } = filterGraph(plan({ ...everything, fonts: [font] }, "mp4"));
    expect(graph.split(";").filter((statement) => statement.includes("ass="))).toStrictEqual([
      "[v16]ass=filename=/work/texts.ass:fontsdir=/work/fonts[v17]",
      "[v17]ass=filename=/work/captions.ass:fontsdir=/work/fonts[v18]",
    ]);
  });

});

describe("filterGraph's images", () => {
  it("draws a footage image under the cursor, where the camera zooms it with the footage", { timeout: 1000 }, () => {
    expect.assertions(2);
    const pinned: Composition = {
        ...example,
        overlays: [...example.overlays, { asset: logo, at: 0, duration: 7525, kind: "image", layer: "footage", rect: { height: 40, left: 1100, top: 700, width: 40 } }],
      },
      { graph, inputs } = filterGraph(plan(pinned, "mp4"));
    expect(inputs.find((input) => input.role === "image0")?.args).toStrictEqual(["-i", "/store/brand/logo.png"]);
    expect(layers(graph).join(" ")).toContain("format overlay scale overlay format overlay format overlay crop color");
  });
});

describe("filterGraph's ends", () => {
  it("ends the picture at \"video\" and the sound at \"audio\", the voice at its moments and full level", { timeout: 1000 }, () => {
    expect.hasAssertions();
    const { audio, graph } = filterGraph(plan(example, "mp4")),
      statements = graph.split(";");
    expect({ audio }).toStrictEqual({ audio: true });
    expect(statements.filter((statement) => statement.endsWith("[video]"))).toStrictEqual(["[v15]pad=ceil(iw/2)*2:ceil(ih/2)*2,format=yuv420p[video]"]);
    expect(statements.slice(-2)).toStrictEqual([
      "[8:a]adelay=delays=6025:all=1[a4]",
      "[a0][a1][a2][a3][a4]amix=inputs=5:normalize=0:duration=longest,aformat=sample_rates=48000:channel_layouts=stereo,apad=whole_dur=7.525,atrim=duration=7.525[audio]",
    ]);
  });

  it("sets a sound's gain when it has one", { timeout: 1000 }, () => {
    expect.assertions(1);
    const music: AssetRef = { path: "music/bed.mp3", sha256: "0".repeat(64) },
      { graph } = filterGraph(plan({ ...example, audio: [{ asset: music, at: 250, gain: 0.5, kind: "music" }] }, "webm"));
    expect(graph).toContain("[4:a]volume=0.5,adelay=delays=250:all=1[a0]");
  });

  it("makes a GIF silent, slower and narrower, with a palette per frame", { timeout: 1000 }, () => {
    expect.assertions(2);
    const { audio, graph } = filterGraph(plan(example, "gif"));
    expect({ audio }).toStrictEqual({ audio: false });
    expect(graph.split(";").slice(-3)).toStrictEqual([
      "[v15]fps=12,scale=w='min(iw,960)':h=-1:flags=lanczos,split[gifa][gifb]",
      "[gifa]palettegen=stats_mode=single[palette]",
      "[gifb][palette]paletteuse=new=1[video]",
    ]);
  });

  it("is just the footage, framed and placed, for a film with nothing else", { timeout: 1000 }, () => {
    expect.assertions(2);
    const bare = filterGraph(plan({ ...example, audio: [], captions: [], chapters: [], cursor: [], overlays: [] }, "mp4"));
    expect({ audio: bare.audio }).toStrictEqual({ audio: false });
    expect(layers(bare.graph)).toStrictEqual(["scale", "crop", "color", "null", "overlay", "pad"]);
  });
});
