import { HttpResponse, http } from "msw";
import { describe, expect, it, onTestFinished } from "vitest";
import type { Store } from "#contracts/plugins";
import { audioMs } from "#adapters/audio";
import { elevenlabs } from "#adapters/elevenlabs";
import { hashJson } from "#core/hash";
import { readFile } from "node:fs/promises";
import { run } from "#core/exec";
import { setupServer } from "msw/node";
import { tempStore } from "#core/temp.fixture";

/** What speaking gives back, and the store the clips went to. */
interface Spoken {
  clips: Awaited<ReturnType<ReturnType<typeof elevenlabs>["speak"]>>;
  store: Store;
}

interface Timed {
  character: string;
  end: number;
  start: number;
}

/* Each line is a one-second tone, and the take leaves half a second of quiet between them. */
const LINES = ["Open the list.", "Add a customer.", "Save."],
  STRIDE = 1.5,
  SAID = 1,
  /* One line's characters, spread evenly over its tone, led by the space said in the quiet before it. */
  timeLine = (line: string, index: number): Timed[] => {
    const each = SAID / line.length,
      start = index * STRIDE;
    return [
      { character: " ", end: start, start: start - (STRIDE - SAID) },
      ...Array.from({ length: line.length }, (_unused, at) => ({ character: line.charAt(at), end: start + (at + 1) * each, start: start + at * each })),
    ];
  },
  /* The character timestamps ElevenLabs would send for the lines said one after another. */
  alignment = (lines: string[]): Record<string, unknown> => {
    // The first line has no space before it.
    const timed = lines.flatMap((line, index) => timeLine(line, index)).slice(1);
    return {
      character_end_times_seconds: timed.map((entry) => entry.end),
      character_start_times_seconds: timed.map((entry) => entry.start),
      characters: timed.map((entry) => entry.character),
    };
  },
  /* Makes a take of tones with ffmpeg, serves it as ElevenLabs would, and says the lines with it. */
  speakFaked = async (lines: string[]): Promise<Spoken> => {
    const store = await tempStore(),
      take = store.path({ path: "take.mp3", sha256: "" }),
      tone = `aevalsrc=sin(440*2*PI*t)*lt(mod(t\\,${String(STRIDE)})\\,${String(SAID)}):d=${String(STRIDE * lines.length - (STRIDE - SAID))}:s=44100`,
      server = setupServer(
        http.post("https://api.elevenlabs.io/v1/text-to-speech/voice123/with-timestamps", async () => {
          const audio = await readFile(take);
          return HttpResponse.json({ alignment: alignment(lines), audio_base64: audio.toString("base64") });
        }),
      );
    onTestFinished(() => {
      server.close();
    });
    server.listen({ onUnhandledRequest: "error" });
    await run("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", tone, "-c:a", "libmp3lame", take]);
    return { clips: await elevenlabs({ apiKey: "eleven-key", voice: "voice123" }).speak(lines, store), store };
  };

describe("elevenlabs, cutting a real take", () => {
  it("stores one clip per line, cut halfway through each pause", async () => {
    expect.assertions(5);
    const { clips, store } = await speakFaked(LINES),
      lengths = await Promise.all(
        clips.map(async (clip) => {
          const ms = await audioMs(store.path(clip.asset));
          return ms;
        }),
      );
    expect(clips.map((clip) => clip.asset.path)).toStrictEqual(LINES.map((line) => `voice/${hashJson({ text: line, voice: "elevenlabs:voice123" })}.mp3`));
    // Cuts at 1.25s and 2.75s of a 4s take; mp3 frames round each clip by a few tens of ms.
    expect(clips[0]?.ms).toBeCloseTo(1250, -2);
    expect(clips[1]?.ms).toBeCloseTo(1500, -2);
    expect(clips[2]?.ms).toBeCloseTo(1250, -2);
    expect(lengths).toStrictEqual(clips.map((clip) => clip.ms));
  }, 60_000);
});
