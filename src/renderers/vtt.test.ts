import { composition, timeline } from "#formats/examples/add-customer";
import { describe, expect, it } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { vtt, vttTime, webVtt } from "#renderers/vtt";
import { folderStore } from "#core/store";
import path from "node:path";
import { tmpdir } from "node:os";

describe(vttTime, () => {
  it("writes hours, minutes, seconds and milliseconds", () => {
    expect.assertions(2);
    expect(vttTime(2650)).toBe("00:00:02.650");
    expect(vttTime(3_723_456.4)).toBe("01:02:03.456");
  }, 1000);
});

describe(webVtt, () => {
  it("writes each caption as a cue, in time order", () => {
    expect.assertions(1);
    expect(
      webVtt([
        { at: 800, duration: 1850, style: "caption", text: "Start from your customer list." },
        { at: 0, duration: 800, style: "caption", text: "Here's how to add a new customer." },
      ]),
    ).toBe("WEBVTT\n\n00:00:00.000 --> 00:00:00.800\nHere's how to add a new customer.\n\n00:00:00.800 --> 00:00:02.650\nStart from your customer list.\n");
  }, 1000);

  it("keeps markup characters literal and blank lines out of a cue, where they would end it", () => {
    expect.assertions(1);
    expect(webVtt([{ at: 0, duration: 1000, style: "caption", text: "Tap <Save> & --> done\n\n  \nNext line" }])).toBe(
      "WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nTap &lt;Save&gt; &amp; --&gt; done\nNext line\n",
    );
  }, 1000);
});

describe(vtt, () => {
  it("writes the composition's captions to renders/<timeline id>.vtt in the store", async () => {
    expect.assertions(3);
    const root = await mkdtemp(path.join(tmpdir(), "quentin-vtt-test-"));
    try {
      const asset = await vtt().render({ composition, timeline }, "vtt", folderStore(root)),
        text = await readFile(path.join(root, "renders", "add-customer.vtt"), "utf8");
      expect(asset.path).toBe("renders/add-customer.vtt");
      expect(text.split("\n\n").slice(0, 2)).toStrictEqual(["WEBVTT", "00:00:00.000 --> 00:00:00.800\nHere's how to add a new customer."]);
      expect(text.split(" --> ")).toHaveLength(6);
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  }, 5000);

  it("refuses another format, and a build with no composition yet", async () => {
    expect.assertions(2);
    const root = await mkdtemp(path.join(tmpdir(), "quentin-vtt-test-")),
      store = folderStore(root);
    try {
      await expect(vtt().render({ composition, timeline }, "srt", store)).rejects.toThrow('The vtt renderer makes captions files ("vtt"); it can\'t make "srt".');
      await expect(vtt().render({ timeline }, "vtt", store)).rejects.toThrow('"add-customer" has no composition yet: build it (the cut pass makes one) before rendering captions.');
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  }, 5000);
});
