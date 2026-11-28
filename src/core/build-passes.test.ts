import type { Build, Voice } from "#contracts/plugins";
import { build, folderCache } from "#core/build";
import { describe, expect, it } from "vitest";
import { narrationContext, scriptedWriter, storyTimeline } from "#passes/narrate.fixture";
import { folderStore } from "#core/store";
import { inTempFolder } from "#core/temp.fixture";
import { narrate } from "#passes/narrate";
import path from "node:path";
import { rm } from "node:fs/promises";
import { voice } from "#passes/voice";

/** What a build is given. */
type BuildOptions = Parameters<typeof build>[0];

/** The script a build carries. */
type Script = NonNullable<Build["script"]>;

const OPENING = { anchor: "open", text: "Here's how to add a customer." },
  CLOSING = { anchor: "close", text: "That's all it takes." },
  SAVING = { anchor: "a4", text: "Save, and he's in your list." },
  /** The writer's draft for the story timeline, then a different one it would give if asked again. */
  DRAFT = JSON.stringify([OPENING, { anchor: "a1", text: "Start from your customer list." }, SAVING, CLOSING]),
  REDRAFT = JSON.stringify([OPENING, { anchor: "a1", text: "Open your customer list." }, SAVING, CLOSING]),
  /**
   * A voice that stores each line's words as its clip and remembers every take.
   * @returns {Voice & { takes: string[][] }} The voice.
   */
  takingVoice = (): Voice & { takes: string[][] } => {
    const takes: string[][] = [];
    return {
      id: "say:samantha",
      speak: async (lines, store) => {
        takes.push(lines);
        const clips = await Promise.all(
          lines.map(async (line, index) => ({ asset: await store.put(`voice/${String(takes.length)}-${String(index)}.txt`, new TextEncoder().encode(line)), ms: 1000 })),
        );
        return clips;
      },
      takes,
    };
  },
  /**
   * The options for the next build, starting from the script the last one made, as
   * `quentin build` does with the saved script.json.
   * @param {BuildOptions} options - The build's options.
   * @param {Build} built - What the last build made.
   * @returns {BuildOptions} The options, with that script.
   */
  savedFrom = (options: BuildOptions, built: Build): BuildOptions => {
    if (!built.script) {
      return options;
    }
    return { ...options, script: built.script };
  },
  /**
   * Deletes the voice clips, keeping the cache and script, then builds again.
   * @param {string} root - The project's folder.
   * @param {BuildOptions} options - The build's options.
   * @param {Build} first - What the first build made.
   * @returns {Promise<Build>} What the second build made.
   */
  rebuiltWithoutClips = async (root: string, options: BuildOptions, first: Build): Promise<Build> => {
    await rm(path.join(root, "voice"), { force: true, recursive: true });
    return build(savedFrom(options, first));
  },
  /**
   * A person's edit of a built script: one line reworded and locked, its recording gone.
   * @param {Script | undefined} built - The built script.
   * @param {string} from - The line's words.
   * @param {string} to - Its new words.
   * @returns {Script} The edited script.
   */
  edited = (built: Script | undefined, from: string, to: string): Script => {
    const script: Script = built ?? { language: "en", lines: [], timeline: "add-customer", version: 1 };
    return {
      ...script,
      lines: script.lines.map((line): Script["lines"][number] => {
        if (line.text === from) {
          return { anchor: line.anchor, locked: true, text: to };
        }
        return line;
      }),
    };
  };

describe("build with narrate and voice", () => {
  it("asks the writer and the voice once, and again only for what a person changed", async () => {
    expect.assertions(5);
    await inTempFolder(async (root) => {
      const writer = scriptedWriter([DRAFT, REDRAFT]),
        speaker = takingVoice(),
        options = {
          cache: folderCache(path.join(root, "cache")),
          context: { ...narrationContext([], writer), store: folderStore(root), voice: speaker },
          passes: [narrate(), voice()],
          timeline: storyTimeline(),
        },
        first = await build(options),
        // Each build starts from the script the one before saved, as `quentin build` does.
        again = await build(savedFrom(options, first)),
        settled = await build(savedFrom(options, again)),
        rebuilt = await build({ ...options, script: edited(settled.script, "Start from your customer list.", "Begin with your customer list.") });
      expect(again).toStrictEqual(first);
      expect(settled).toStrictEqual(first);
      expect(writer.requests).toHaveLength(1);
      expect(speaker.takes).toStrictEqual([
        ["Here's how to add a customer.", "Start from your customer list.", "Name and phone number are all you need.", "Save, and he's in your list.", "That's all it takes."],
        ["Begin with your customer list."],
      ]);
      expect(rebuilt.script?.lines.map((line) => [line.text, line.audio?.voice])).toStrictEqual([
        ["Here's how to add a customer.", "say:samantha"],
        ["Begin with your customer list.", "say:samantha"],
        ["Name and phone number are all you need.", "say:samantha"],
        ["Save, and he's in your list.", "say:samantha"],
        ["That's all it takes.", "say:samantha"],
      ]);
    });
  }, 5000);

  it("says the lines again when their clips were deleted but the cache and script kept", async () => {
    expect.assertions(3);
    await inTempFolder(async (root) => {
      const speaker = takingVoice(),
        logged: string[] = [],
        context = { ...narrationContext(logged, scriptedWriter([DRAFT])), store: folderStore(root), voice: speaker },
        options = { cache: folderCache(path.join(root, "cache")), context, passes: [narrate(), voice()], timeline: storyTimeline() },
        first = await build(options),
        again = await rebuiltWithoutClips(root, options, first);
      expect(speaker.takes).toHaveLength(2);
      expect(speaker.takes[1]).toStrictEqual(speaker.takes[0]);
      expect(again.script?.lines.map((line) => line.audio?.asset.path)).toStrictEqual([0, 1, 2, 3, 4].map((index) => path.join("voice", `2-${String(index)}.txt`)));
    });
  }, 5000);
});
