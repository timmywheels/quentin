import type { Build, PassContext, Voice } from "#contracts/plugins";
import type { Line, Script } from "#formats/script";
import { describe, expect, it } from "vitest";
import { folderStore } from "#core/store";
import { hashBytes } from "#core/hash";
import { inTempFolder } from "#core/temp.fixture";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { timeline } from "#formats/examples/add-customer";
import { voice } from "#passes/voice";

/** A voice that stores each line's words as its clip and remembers every take. */
interface TextVoice extends Voice {
  readonly takes: string[][];
}

const MS_PER_CHARACTER = 60,
  OLD = { asset: { path: "voice/old.mp3", sha256: "0".repeat(64) }, ms: 500 },
  /**
   * A voice whose clips hold the words they say, so a test can read back what went where.
   * @param {string} id - The voice's id.
   * @param {number} drop - How many clips to leave off the end, to play a broken voice.
   * @returns {TextVoice} The voice.
   */
  textVoice = (id: string, drop = 0): TextVoice => {
    const takes: string[][] = [];
    return {
      id,
      speak: async (lines, store) => {
        takes.push(lines);
        const clips = await Promise.all(
          lines.map(async (line, index) => ({
            asset: await store.put(`voice/${String(takes.length)}-${String(index)}.txt`, new TextEncoder().encode(line)),
            ms: line.length * MS_PER_CHARACTER,
          })),
        );
        return clips.slice(0, clips.length - drop);
      },
      takes,
    };
  },
  /**
   * A build of the example timeline with a script of these lines.
   * @param {Line[]} lines - The script's lines.
   * @returns {Build} The build.
   */
  scripted = (lines: Line[]): Build => {
    const script: Script = { language: "en", lines, timeline: "add-customer", version: 1 };
    return { script, timeline };
  },
  /**
   * Stores the old clip the tests' lines point at, as an earlier build would have.
   * @param {string} root - The store's folder.
   * @returns {Promise<void>} Resolves once it is stored.
   */
  storeOldClip = async (root: string): Promise<void> => {
    await folderStore(root).put(OLD.asset.path, new TextEncoder().encode("old"));
  },
  /**
   * A context that builds in a folder, with a voice.
   * @param {string} root - The folder.
   * @param {Voice} speaker - The voice.
   * @returns {PassContext} The context.
   */
  contextIn = (root: string, speaker?: Voice): PassContext => {
    const context: PassContext = { audience: "external", brand: { name: "Acme" }, log: () => {
        /* These tests read the script, not the log. */
      }, store: folderStore(root) };
    if (speaker) {
      return { ...context, voice: speaker };
    }
    return context;
  };

describe(voice, () => {
  it("says every line in one take and puts each clip on its line", async () => {
    expect.assertions(3);
    await inTempFolder(async (root) => {
      const speaker = textVoice("say:samantha"),
        built = await voice().run(scripted([{ anchor: "open", text: "Adding Omar." }, { anchor: "close", text: "Done." }]), contextIn(root, speaker)),
        audio = built.script?.lines.map((line) => line.audio);
      expect(speaker.takes).toStrictEqual([["Adding Omar.", "Done."]]);
      expect(audio).toStrictEqual([
        { asset: { path: path.join("voice", "1-0.txt"), sha256: hashBytes("Adding Omar.") }, ms: 720, text: "Adding Omar.", voice: "say:samantha" },
        { asset: { path: path.join("voice", "1-1.txt"), sha256: hashBytes("Done.") }, ms: 300, text: "Done.", voice: "say:samantha" },
      ]);
      await expect(readFile(path.join(root, "voice", "1-1.txt"), "utf8")).resolves.toBe("Done.");
    });
  }, 5000);

  it("keeps what this voice already said and says again what another voice said", async () => {
    expect.assertions(2);
    await inTempFolder(async (root) => {
      await storeOldClip(root);
      const speaker = textVoice("say:samantha"),
        lines: Line[] = [
          { anchor: "open", audio: { ...OLD, text: "Adding Omar.", voice: "say:samantha" }, text: "Adding Omar." },
          { anchor: { action: "a1" }, audio: { ...OLD, text: "Start from your list.", voice: "elevenlabs:eric" }, text: "Start from your list." },
          { anchor: "close", text: "Done." },
        ],
        built = await voice().run(scripted(lines), contextIn(root, speaker));
      expect(speaker.takes).toStrictEqual([["Start from your list.", "Done."]]);
      expect(built.script?.lines.map((line) => line.audio?.voice)).toStrictEqual(["say:samantha", "say:samantha", "say:samantha"]);
    });
  }, 5000);

  it("says again a line whose words were edited since this voice said it", async () => {
    expect.assertions(2);
    await inTempFolder(async (root) => {
      await storeOldClip(root);
      const speaker = textVoice("say:samantha"),
        lines: Line[] = [
          { anchor: "open", audio: { ...OLD, text: "Adding Omar.", voice: "say:samantha" }, text: "Adding Omar." },
          { anchor: "close", audio: { ...OLD, text: "Done.", voice: "say:samantha" }, text: "And he's saved." },
        ],
        built = await voice().run(scripted(lines), contextIn(root, speaker));
      expect(speaker.takes).toStrictEqual([["And he's saved."]]);
      expect(built.script?.lines.map((line) => line.audio?.text)).toStrictEqual(["Adding Omar.", "And he's saved."]);
    });
  }, 5000);
});

describe("voice and clips gone from the store", () => {
  it("says again a line whose clip was deleted, though the script still points at it", async () => {
    expect.assertions(2);
    await inTempFolder(async (root) => {
      const speaker = textVoice("say:samantha"),
        lines: Line[] = [{ anchor: "open", audio: { ...OLD, text: "Adding Omar.", voice: "say:samantha" }, text: "Adding Omar." }],
        built = await voice().run(scripted(lines), contextIn(root, speaker));
      expect(speaker.takes).toStrictEqual([["Adding Omar."]]);
      expect(built.script?.lines[0]?.audio?.asset.path).toBe(path.join("voice", "1-0.txt"));
    });
  }, 5000);
});

describe("voice with nothing to say", () => {
  it("does nothing when every line is already said by this voice", async () => {
    expect.assertions(2);
    await inTempFolder(async (root) => {
      await storeOldClip(root);
      const speaker = textVoice("say:samantha"),
        input = scripted([{ anchor: "open", audio: { ...OLD, text: "Adding Omar.", voice: "say:samantha" }, text: "Adding Omar." }]),
        built = await voice().run(input, contextIn(root, speaker));
      expect(speaker.takes).toStrictEqual([]);
      expect(built).toBe(input);
    });
  }, 5000);

  it("does nothing without a voice or a script", async () => {
    expect.assertions(2);
    await inTempFolder(async (root) => {
      const input = scripted([{ anchor: "open", text: "Adding Omar." }]),
        unvoiced = voice().run(input, contextIn(root)),
        unscripted = voice().run({ timeline }, contextIn(root, textVoice("say:samantha")));
      await expect(unvoiced).resolves.toBe(input);
      await expect(unscripted).resolves.toStrictEqual({ timeline });
    });
  }, 5000);

  it("fails, naming the voice, when it gives back fewer clips than lines", async () => {
    expect.assertions(1);
    await inTempFolder(async (root) => {
      const input = scripted([{ anchor: "open", text: "Adding Omar." }, { anchor: "close", text: "Done." }]),
        context = contextIn(root, textVoice("say:broken", 1));
      await expect(voice().run(input, context)).rejects.toThrow(
        "The voice say:broken gave back 1 clips for 2 lines.",
      );
    });
  }, 5000);
});
