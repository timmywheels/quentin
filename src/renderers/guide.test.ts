import { describe, expect, it } from "vitest";
import { guide, guideMarkdown } from "#renderers/guide";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { phoneBlurred, renderGuide } from "#renderers/shots.fixture";
import { script, timeline } from "#formats/examples/add-customer";
import type { Timeline } from "#formats/timeline";
import { folderStore } from "#core/store";
import path from "node:path";
import { tmpdir } from "node:os";

const GUIDE = `# Add a customer

Here's how to add a new customer.

1. Start from your customer list.

   ![Open the form for a new customer.](add-customer/list.png)

2. Name and phone number are all you need.

   ![Enter his name.](add-customer/form.png)

3. Enter his phone number.

   ![Enter his phone number.](add-customer/named.png)

4. Save, and he's in your list.

   ![Save the new customer.](add-customer/filled.png)

That's it.
`;

describe(guideMarkdown, () => {
  it("heads the guide with the scenario's title and makes each action a step: its line, or its why, over its screenshot", () => {
    expect.assertions(2);
    const { copies, markdown } = guideMarkdown(timeline, script);
    expect(markdown).toBe(GUIDE);
    expect(copies.map((copy) => `${copy.from.path} -> ${copy.to}`)).toStrictEqual([
      "add-customer/list.png -> renders/add-customer/list.png",
      "add-customer/form.png -> renders/add-customer/form.png",
      "add-customer/named.png -> renders/add-customer/named.png",
      "add-customer/filled.png -> renders/add-customer/filled.png",
    ]);
  }, 1000);

  it("reads whole from the whys alone before a script is written, leaving out failed actions and waits", () => {
    expect.assertions(1);
    const edited: Timeline = {
      ...timeline,
      events: [
        ...timeline.events.slice(0, 2),
        { action: { kind: "wait", ms: 500 }, before: "form", by: { kind: "script" }, end: 2900, id: "w1", kind: "action", ok: true, start: 2400, why: "let the form load" },
        { action: { key: "Enter", kind: "press" }, before: "form", by: { kind: "script" }, end: 3000, error: "Nothing focused", id: "f1", kind: "action", ok: false, start: 2950, why: "submit early" },
        ...timeline.events.slice(2),
      ],
    };
    expect(guideMarkdown(edited, null).markdown.split("\n").filter((line) => /^\d+\. /u.test(line))).toStrictEqual([
      "1. Open the form for a new customer.",
      "2. Enter his name.",
      "3. Enter his phone number.",
      "4. Save the new customer.",
    ]);
  }, 1000);

  it("encodes brackets in a screenshot's link, which would end the Markdown link early", () => {
    expect.assertions(1);
    const odd: Timeline = { ...timeline, events: timeline.events.slice(0, 2), id: "a)b (2)" };
    expect(guideMarkdown(odd, null).markdown).toContain("![Open the form for a new customer.](a%29b%20%282%29/list.png)");
  }, 1000);
});

describe(guide, () => {
  it("writes the guide to renders/<timeline id>.md with each screenshot copied beside it", async () => {
    expect.assertions(3);
    const root = await mkdtemp(path.join(tmpdir(), "quentin-guide-test-")),
      store = folderStore(root),
      shots = ["list", "form", "named", "filled"];
    try {
      await Promise.all(
        shots.map(async (name) => {
          await store.put(`add-customer/${name}.png`, new TextEncoder().encode(`${name} screenshot`));
        }),
      );
      const asset = await guide().render({ script, timeline }, "md", store),
        copied = await Promise.all(
          shots.map(async (name) => {
            const text = await readFile(path.join(root, "renders", "add-customer", `${name}.png`), "utf8");
            return text;
          }),
        );
      expect(asset.path).toBe("renders/add-customer.md");
      await expect(readFile(path.join(root, asset.path), "utf8")).resolves.toBe(GUIDE);
      expect(copied).toStrictEqual(["list screenshot", "form screenshot", "named screenshot", "filled screenshot"]);
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  }, 5000);

  it("refuses another format", async () => {
    expect.assertions(1);
    const store = folderStore(tmpdir());
    await expect(guide().render({ timeline }, "html", store)).rejects.toThrow('The guide renderer makes Markdown ("md"); it can\'t make "html".');
  }, 1000);
});

describe("guide with redactions", () => {
  it("blurs in each screenshot what the film blurs while that screen's action starts, and copies the others as they are", async () => {
    expect.assertions(3);
    // From 3.2s the film blurs the Phone field: "named" is on screen then, and "filled" after.
    const rendered = await renderGuide(phoneBlurred(3200, 4325));
    await expect(rendered.untouched(["list", "form"])).resolves.toStrictEqual([true, true]);
    await expect(rendered.changed("named")).resolves.toStrictEqual({ inside: true, outside: 0 });
    await expect(rendered.changed("filled")).resolves.toStrictEqual({ inside: true, outside: 0 });
  }, 20_000);

  it("refuses to publish a screenshot it can't blur, rather than copying it raw", async () => {
    expect.assertions(1);
    await expect(renderGuide(phoneBlurred(3200, 1000), new TextEncoder().encode("a screenshot"))).rejects.toThrow("The guide can't blur what the film hides in add-customer/named.png: It isn't a PNG.");
  }, 5000);
});

describe("guideMarkdown: the heading", () => {
  it("keeps Markdown in the words literal, heads a guide with no title with its goal, and leaves out the picture when a screen is missing", () => {
    expect.assertions(1);
    const { title: _title, ...untitled } = timeline,
      bare: Timeline = { ...untitled, events: timeline.events.slice(0, 2), goal: "Use *bold* [links] <html>.", screens: {} },
      lines = { ...script, lines: [{ anchor: "open" as const, text: "1. Tap # then_go" }, { anchor: { action: "a1" }, text: "- Click `Add`" }] };
    expect(guideMarkdown(bare, lines).markdown).toBe(String.raw`# Use \*bold\* \[links\] \<html\>

1\. Tap # then\_go

1. \- Click \`Add\`
`);
  }, 1000);
});
