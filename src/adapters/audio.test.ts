import { checkLines, eachLineOnce } from "#adapters/audio";
import { describe, expect, it } from "vitest";

describe(checkLines, () => {
  it("names the first line with nothing to say", () => {
    expect.assertions(2);
    expect(() => {
      checkLines(["Open the list.", "  ", ""]);
    }).toThrow("Line 2 is empty: there is nothing to say.");
    expect(() => {
      checkLines(["Open the list."]);
    }).not.toThrow();
  }, 1000);
});

describe(eachLineOnce, () => {
  it("makes a line said twice once, from its first position, and keeps the order", async () => {
    expect.assertions(2);
    const made: string[] = [],
      clips = await eachLineOnce(["Hi.", "Go.", "Hi."], async (line, index) => {
        made.push(`${line}@${String(index)}`);
        await Promise.resolve();
        return { asset: { path: `voice/${line}.m4a`, sha256: "" }, ms: index };
      });
    expect(made).toStrictEqual(["Hi.@0", "Go.@1"]);
    expect(clips).toStrictEqual([
      { asset: { path: "voice/Hi..m4a", sha256: "" }, ms: 0 },
      { asset: { path: "voice/Go..m4a", sha256: "" }, ms: 1 },
      { asset: { path: "voice/Hi..m4a", sha256: "" }, ms: 0 },
    ]);
  }, 1000);
});
