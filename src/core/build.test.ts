import type { Build, Pass, PassContext, Voice } from "#contracts/plugins";
import { build, folderCache } from "#core/build";
import { composition, script, timeline } from "#formats/examples/add-customer";
import { describe, expect, it } from "vitest";
import { fakeJudge, fakeWriter } from "#core/run-fixture";
import { rm, writeFile } from "node:fs/promises";
import { folderStore } from "#core/store";
import { inTempFolder } from "#core/temp.fixture";
import path from "node:path";
import { plain } from "#presets/plain";

/** A pass that counts its runs and leaves a mark on the timeline's goal. */
interface CountingPass extends Pass {
  runs: () => number;
}

/**
 * A pass that appends its mark to the goal, so the order passes ran in shows in the output.
 * @param {string} mark - What it appends.
 * @param {number} version - Its version.
 * @returns {CountingPass} The pass.
 */
const marking = (mark: string, version = 1): CountingPass => {
    let count = 0;
    return {
      name: `mark-${mark}`,
      run: async (input) => {
        count += 1;
        await Promise.resolve();
        return { ...input, timeline: { ...input.timeline, goal: `${input.timeline.goal}+${mark}` } };
      },
      runs: () => count,
      version,
    };
  },
  /**
   * A pass that stores a clip and points the script's first line at it, as the voice pass does.
   * @returns {CountingPass} The pass.
   */
  recording = (): CountingPass => {
    let count = 0;
    return {
      name: "record-clip",
      run: async (input, context) => {
        count += 1;
        const asset = await context.store.put("voice/clip.txt", new TextEncoder().encode("Adding Omar.")),
          line = { anchor: "open" as const, audio: { asset, ms: 900, text: "Adding Omar.", voice: "say:samantha" }, text: "Adding Omar." };
        return { ...input, script: { language: "en", lines: [line], timeline: input.timeline.id, version: 1 } };
      },
      runs: () => count,
      uses: [],
      version: 1,
    };
  },
  /**
   * Builds once per context, one after another, so each build can hit what the last cached.
   * @param {PassContext[]} contexts - The contexts, in order.
   * @param {(context: PassContext) => Promise<void>} each - The build for one.
   * @returns {Promise<void>} Resolves after the last.
   */
  buildInTurn = async (contexts: readonly PassContext[], each: (context: PassContext) => Promise<void>): Promise<void> => {
    const [first, ...rest] = contexts;
    if (!first) {
      return;
    }
    await each(first);
    await buildInTurn(rest, each);
  },
  /**
   * A voice that is never asked to speak: only its id matters to the cache.
   * @param {string} id - The voice's id.
   * @returns {Voice} The voice.
   */
  silentVoice = (id: string): Voice => ({
    id,
    speak: async () => {
      await Promise.resolve();
      throw new Error("Not asked to speak in these tests.");
    },
  }),
  /**
   * A context for building in a folder, with its log kept.
   * @param {string} root - The folder.
   * @param {string[]} logged - Where log lines go.
   * @returns {PassContext} The context.
   */
  contextIn = (root: string, logged: string[]): PassContext => ({
    audience: "external",
    brand: { name: "Acme" },
    log: (message) => {
      logged.push(message);
    },
    store: folderStore(root),
  });

describe(build, () => {
  it("runs the passes in order, each given what the one before made", { timeout: 5000 }, async () => {
    expect.assertions(2);
    await inTempFolder(async (root) => {
      const built = await build({ context: contextIn(root, []), passes: [marking("one"), marking("two")], script, timeline });
      expect(built.timeline.goal).toBe(`${timeline.goal}+one+two`);
      expect(built.script).toStrictEqual(script);
    });
  });

  it("skips a pass whose input was built before", { timeout: 5000 }, async () => {
    expect.hasAssertions();
    await inTempFolder(async (root) => {
      const logged: string[] = [],
        pass = marking("one"),
        options = { cache: folderCache(path.join(root, "cache")), context: contextIn(root, logged), passes: [pass], timeline },
        first = await build(options),
        second = await build(options);
      expect(pass.runs()).toBe(1);
      expect(second).toStrictEqual(first);
      expect(second.timeline.goal).toBe(`${timeline.goal}+one`);
      expect(logged).toStrictEqual(["mark-one: running", "mark-one: unchanged, skipped"]);
    });
  });
});

describe("build's check", () => {
  it("fails a build whose passes made a composition that won't render, naming why", { timeout: 5000 }, async () => {
    expect.assertions(1);
    const badge: Pass = {
      name: "badge",
      run: async (input) => {
        await Promise.resolve();
        const overlay = { at: 0, duration: 800, kind: "text", rect: { height: 60, left: 0, top: 0, width: 400 }, style: "badge", text: "New" } as const;
        return { ...input, composition: { ...composition, overlays: [...composition.overlays, overlay] } };
      },
      version: 1,
    };
    await inTempFolder(async (root) => {
      await expect(build({ context: contextIn(root, []), passes: [badge], timeline })).rejects.toThrow(
        `The passes made a composition that won't render: The text "New" uses style "badge", which isn't defined.`,
      );
    });
  });
});

describe("build's cache", () => {
  it("runs a pass again when its input, version or context's identity changes", { timeout: 5000 }, async () => {
    expect.assertions(1);
    await inTempFolder(async (root) => {
      const cache = folderCache(path.join(root, "cache")),
        pass = marking("one"),
        context = contextIn(root, []),
        variants: [Pass, Build["timeline"], PassContext][] = [
          [pass, timeline, context],
          [pass, { ...timeline, outcome: "Omar and Priya are in the list." }, context],
          [{ ...pass, version: 2 }, timeline, context],
          [pass, timeline, { ...context, audience: "internal" }],
          [pass, timeline, { ...context, voice: silentVoice("say:samantha") }],
          [pass, timeline, { ...context, brand: { name: "Acme Labs" } }],
          [pass, timeline, { ...context, brand: { logo: { path: "logo.png", sha256: "1".repeat(64) }, name: "Acme" } }],
          [pass, timeline, { ...context, writer: fakeWriter([]) }],
          [pass, timeline, { ...context, writer: { ...fakeWriter([]), model: "a-better-writer" } }],
          [pass, timeline, { ...context, judge: fakeJudge(() => ({})) }],
          [pass, timeline, { ...context, judge: { ...fakeJudge(() => ({})), model: "a-better-judge" } }],
        ];
      await Promise.all(
        variants.map(async ([variant, input, used]) => {
          await build({ cache, context: used, passes: [variant], timeline: input });
        }),
      );
      expect(pass.runs()).toBe(variants.length);
    });
  });

});

describe("build's cache and the context", () => {
  it("keys a pass only by the parts of the context it says it reads", { timeout: 5000 }, async () => {
    expect.assertions(1);
    await inTempFolder(async (root) => {
      const cache = folderCache(path.join(root, "cache")),
        pass: CountingPass = { ...marking("one"), uses: ["voice"] },
        context = contextIn(root, []),
        variants: PassContext[] = [
          context,
          { ...context, audience: "internal" },
          { ...context, brand: { name: "Acme Labs" } },
          { ...context, writer: fakeWriter([]) },
          { ...context, judge: fakeJudge(() => ({})) },
          { ...context, voice: silentVoice("say:samantha") },
        ];
      await buildInTurn(variants, async (used) => {
        await build({ cache, context: used, passes: [pass], timeline });
      });
      // The first build and the new voice: nothing else it reads changed.
      expect(pass.runs()).toBe(2);
    });
  });

});

describe("build's cache and the store", () => {
  it("runs a pass again when a file its cached build points at is gone", { timeout: 5000 }, async () => {
    expect.assertions(2);
    await inTempFolder(async (root) => {
      const logged: string[] = [],
        pass = recording(),
        options = { cache: folderCache(path.join(root, "cache")), context: contextIn(root, logged), passes: [pass], timeline };
      await build(options);
      await rm(path.join(root, "voice"), { force: true, recursive: true });
      await build(options);
      expect(pass.runs()).toBe(2);
      expect(logged).toStrictEqual(["record-clip: running", `record-clip: running again, since files it made are gone: ${path.join("voice", "clip.txt")}`]);
    });
  });


  it("hits the cache whatever the log or store, which can't change a pass's output", { timeout: 5000 }, async () => {
    expect.assertions(1);
    await inTempFolder(async (root) => {
      const cache = folderCache(path.join(root, "cache")),
        pass = marking("one");
      await build({ cache, context: contextIn(root, []), passes: [pass], timeline });
      await build({ cache, context: contextIn(path.join(root, "elsewhere"), []), passes: [pass], timeline });
      expect(pass.runs()).toBe(1);
    });
  });

  it("re-runs only the passes after the first one whose input changed", { timeout: 5000 }, async () => {
    expect.assertions(2);
    await inTempFolder(async (root) => {
      const cache = folderCache(path.join(root, "cache")),
        first = marking("one"),
        second = marking("two"),
        context = contextIn(root, []);
      await build({ cache, context, passes: [first, second], timeline });
      await build({ cache, context, passes: [{ ...first, version: 2 }, second], timeline });
      expect(first.runs()).toBe(2);
      // The second pass sees the same input, since version 2 of the first makes the same build.
      expect(second.runs()).toBe(1);
    });
  });
});

describe("build's cache and pass settings", () => {
  it("keys a pass by its settings: different settings run again, the same settings hit", { timeout: 5000 }, async () => {
    expect.assertions(1);
    await inTempFolder(async (root) => {
      const cache = folderCache(path.join(root, "cache")),
        pass = marking("one"),
        context = contextIn(root, []),
        runWith = async (settings: unknown): Promise<void> => {
          await build({ cache, context, passes: [{ ...pass, settings }], timeline });
        };
      await runWith({ zoom: 2 });
      await runWith({ zoom: 3 });
      await runWith({ zoom: 2 });
      expect(pass.runs()).toBe(2);
    });
  });
});

describe(folderCache, () => {
  it("returns null for a key it doesn't have, and a build it was given", { timeout: 5000 }, async () => {
    expect.assertions(2);
    await inTempFolder(async (root) => {
      const cache = folderCache(path.join(root, "cache"));
      await expect(cache.get("missing")).resolves.toBeNull();
      await cache.set("kept", { script, timeline });
      await expect(cache.get("kept")).resolves.toStrictEqual({ script, timeline });
    });
  });

  it("names a cache file that isn't a build", { timeout: 5000 }, async () => {
    expect.assertions(1);
    await inTempFolder(async (root) => {
      await writeFile(path.join(root, "broken.json"), "[]");
      await expect(folderCache(root).get("broken")).rejects.toThrow("broken.json isn't a cached build: delete it and build again.");
    });
  });
});

describe("build's cache and a window's files", () => {
  it("draws a window again when its backdrop and mask are gone", { timeout: 20_000 }, async () => {
    expect.assertions(1);
    await inTempFolder(async (root) => {
      const logged: string[] = [],
        options = { cache: folderCache(path.join(root, "cache")), context: contextIn(root, logged), passes: plain({ window: {} }).passes, script, timeline };
      await build(options);
      await rm(path.join(root, "window"), { force: true, recursive: true });
      await build(options);
      expect(logged.filter((line) => line.startsWith("window: running again"))).toHaveLength(1);
    });
  });
});
