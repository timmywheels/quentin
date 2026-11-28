import { describe, expect, it } from "vitest";
import { hashJson } from "#core/hash";
import { run } from "#core/exec";
import { say } from "#adapters/say";
import { tempStore } from "#core/temp.fixture";

const LINES = ["Open the customer list.", "-v is not an option here.", "Open the customer list."],
  /* The audio codec of a file, by ffprobe. */
  codecOf = async (file: string): Promise<string> => {
    const printed = await run("ffprobe", ["-v", "error", "-select_streams", "a:0", "-show_entries", "stream=codec_name", "-of", "csv=p=0", file]);
    return printed.trim();
  },
  /* A voice this Mac has: the first one say lists, since which voices are installed varies. */
  someVoice = async (): Promise<string> => {
    const listed = await run("say", ["-v", "?"]),
      name = /^(?<name>\S.*?)\s+[a-z]{2,3}_[A-Z]{2}\s/mu.exec(listed)?.groups?.name ?? "";
    if (name === "") {
      throw new Error("This Mac lists no say voices.");
    }
    return name;
  };

describe("say, on a Mac", () => {
  it("says each line to an AAC clip stored by its voice and words", async () => {
    expect.assertions(4);
    const store = await tempStore(),
      clips = await say().speak(LINES, store),
      codecs = await Promise.all(
        clips.map(async (clip) => {
          const codec = await codecOf(store.path(clip.asset));
          return codec;
        }),
      );
    expect(clips.map((clip) => clip.asset.path)).toStrictEqual(LINES.map((line) => `voice/${hashJson({ text: line, voice: "say:default" })}.m4a`));
    expect(clips[0]).toStrictEqual(clips[2]);
    expect(clips.map((clip) => Math.sign(clip.ms))).toStrictEqual([1, 1, 1]);
    expect(codecs).toStrictEqual(["aac", "aac", "aac"]);
  }, 60_000);

  it("speaks in the voice it was given", async () => {
    expect.assertions(1);
    const voice = await someVoice(),
      clips = await say({ voice }).speak(["Save."], await tempStore());
    expect(clips[0]?.asset.path).toBe(`voice/${hashJson({ text: "Save.", voice: `say:${voice}` })}.m4a`);
  }, 60_000);

  it("says which voice it couldn't find", async () => {
    expect.assertions(1);
    await expect(say({ voice: "Nobody" }).speak(["Save."], await tempStore())).rejects.toThrow(
      `This Mac has no say voice called "Nobody". See the voices with: say -v '?'`,
    );
  }, 60_000);
});
