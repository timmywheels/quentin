import { describe, expect, it } from "vitest";
import { folder } from "#adapters/folder";
import { folderStore } from "#core/store";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { readFile } from "node:fs/promises";
import { renderedGuide } from "#adapters/guide.fixture";
import { tempDir } from "#core/temp.fixture";

const ABOUT = { timeline: "add-customer", title: "Add a customer" },
  /* The images a Markdown text links to, as written. */
  imagesIn = (markdown: string): string[] => [...markdown.matchAll(/!\[[^\]]*\]\((?<link>[^)]+)\)/gu)].map((match) => match.groups?.link ?? ""),
  /* Publishes the example's guide into a new folder, and gives the images its Markdown links to there. */
  publishGuide = async (): Promise<{ links: string[]; target: string }> => {
    const { output, store } = await renderedGuide(),
      target = path.join(await tempDir(), "films");
    await folder(target).publish([output], ABOUT, store);
    return { links: imagesIn(await readFile(path.join(target, "add-customer.md"), "utf8")), target };
  },
  /* What each linked file holds, read from the folder the Markdown is in. */
  readLinked = async (dir: string, links: string[]): Promise<string[]> => {
    const texts = await Promise.all(
      links.map(async (link) => {
        const text = await readFile(path.join(dir, decodeURIComponent(link)), "utf8");
        return text;
      }),
    );
    return texts;
  };

describe(folder, () => {
  it("copies every output into the folder, creating it, and links to it", async () => {
    expect.assertions(3);
    const dir = await tempDir(),
      store = folderStore(path.join(dir, "project")),
      target = path.join(dir, "out", "films"),
      outputs = [
        { asset: await store.put("renders/add-customer.mp4", Uint8Array.of(1, 2, 3)), format: "mp4" },
        { asset: await store.put("renders/add-customer.vtt", new TextEncoder().encode("WEBVTT\n")), format: "vtt" },
      ];
    await expect(folder(target).publish(outputs, ABOUT, store)).resolves.toStrictEqual({ url: pathToFileURL(target).href });
    expect([...(await readFile(path.join(target, "add-customer.mp4")))]).toStrictEqual([1, 2, 3]);
    await expect(readFile(path.join(target, "add-customer.vtt"), "utf8")).resolves.toBe("WEBVTT\n");
  }, 5000);

  it("publishes a guide with its screenshots, so every image it links to is there", async () => {
    expect.assertions(2);
    const { links, target } = await publishGuide();
    expect(links).toHaveLength(4);
    // Each screenshot holds its own name in the store: each link found the right one.
    await expect(readLinked(target, links)).resolves.toStrictEqual(["add-customer/list.png", "add-customer/form.png", "add-customer/named.png", "add-customer/filled.png"]);
  }, 5000);

  it("refuses a guide that links outside its own folder", async () => {
    expect.assertions(1);
    const store = folderStore(await tempDir()),
      asset = await store.put("renders/add-customer.md", new TextEncoder().encode("![key](../../.ssh/id_rsa)\n"));
    await expect(folder(await tempDir()).publish([{ asset, format: "md" }], ABOUT, store)).rejects.toThrow(
      "renders/add-customer.md links to ../../.ssh/id_rsa, outside its own folder, so it can't be published with it.",
    );
  }, 5000);

  it("says so when there is nothing to copy", async () => {
    expect.assertions(1);
    const dir = await tempDir();
    await expect(folder(dir).publish([], ABOUT, folderStore(dir))).rejects.toThrow("There is nothing to publish: no outputs were given.");
  }, 5000);
});
