import { composition, script, timeline } from "#formats/examples/add-customer";
import { describe, expect, it } from "vitest";
import { readFile, writeFile } from "node:fs/promises";
import type { Line } from "#formats/script";
import { hashBytes } from "#core/hash";
import { inTempFolder } from "#core/temp.fixture";
import { openProject } from "#core/project";
import path from "node:path";

/**
 * A line whose keys arrive out of order, parsed since a literal here must be written sorted.
 * @returns {Line} The line, "text" ahead of "anchor".
 */
const unsortedLine = (): Line => {
    const value: unknown = JSON.parse('{"text":"Hi.","anchor":"open"}');
    if (typeof value !== "object" || value === null || !("text" in value) || !("anchor" in value)) {
      throw new TypeError("The fixture should parse to a line.");
    }
    return { ...value, anchor: "open", text: "Hi." };
  };

describe(openProject, () => {
  it("keeps a project in a folder named by its id, with its store there", async () => {
    expect.assertions(2);
    await inTempFolder(async (dir) => {
      const project = openProject(dir, "add-customer"),
        asset = await project.store.put("screens/s1.png", new Uint8Array(1));
      expect(project.root).toBe(path.join(dir, "add-customer"));
      expect(project.store.path(asset)).toBe(path.join(dir, "add-customer", "screens", "s1.png"));
    });
  }, 5000);

  it("refuses an id that isn't one folder inside the projects folder", () => {
    expect.assertions(4);
    expect(() => openProject("projects", "../app")).toThrow('Scenario id "../app" must be a simple folder name: letters, digits, dots, dashes and underscores.');
    expect(() => openProject("projects", "a/b")).toThrow('Scenario id "a/b" must be a simple folder name');
    expect(() => openProject("projects", "")).toThrow('Scenario id "" must be a simple folder name');
    expect(() => openProject("projects", ".")).toThrow('Scenario id "." must be a simple folder name');
  }, 1000);

  it("reads null for files not written yet", async () => {
    expect.assertions(3);
    await inTempFolder(async (dir) => {
      const project = openProject(dir, "add-customer");
      await expect(project.readTimeline()).resolves.toBeNull();
      await expect(project.readScript()).resolves.toBeNull();
      await expect(project.readComposition()).resolves.toBeNull();
    });
  }, 5000);
});

describe("a project's files", () => {
  it("reads back what it wrote", async () => {
    expect.assertions(3);
    await inTempFolder(async (dir) => {
      const project = openProject(dir, "add-customer");
      await Promise.all([project.writeTimeline(timeline), project.writeScript(script), project.writeComposition(composition)]);
      await expect(project.readTimeline()).resolves.toStrictEqual(timeline);
      await expect(project.readScript()).resolves.toStrictEqual(script);
      await expect(project.readComposition()).resolves.toStrictEqual(composition);
    });
  }, 5000);

  it("writes JSON that diffs well: two-space indents, sorted keys, a closing newline", async () => {
    expect.assertions(2);
    await inTempFolder(async (dir) => {
      const project = openProject(dir, "add-customer"),
        asset = await project.writeScript({ language: "en", lines: [unsortedLine()], timeline: "add-customer", version: 1 }),
        text = await readFile(path.join(dir, "add-customer", "script.json"), "utf8");
      expect(asset).toStrictEqual({ path: "script.json", sha256: hashBytes(text) });
      expect(text).toBe(
        [
          "{",
          '  "language": "en",',
          '  "lines": [',
          "    {",
          '      "anchor": "open",',
          '      "text": "Hi."',
          "    }",
          "  ],",
          '  "timeline": "add-customer",',
          '  "version": 1',
          "}",
          "",
        ].join("\n"),
      );
    });
  }, 5000);

  it("refuses a file in a version it doesn't read", async () => {
    expect.assertions(1);
    await inTempFolder(async (dir) => {
      const project = openProject(dir, "add-customer"),
        file = path.join(dir, "add-customer", "timeline.json");
      await project.writeTimeline(timeline);
      await writeFile(file, JSON.stringify({ ...timeline, version: 2 }));
      await expect(project.readTimeline()).rejects.toThrow(`${file} is version 2; this Quentin reads version 1.`);
    });
  }, 5000);
});
