/**
 * The Mac's `say` command as a Voice: free, offline and instant, for drafts and internal
 * films. It can't say several lines as one take, so each line is said on its own, to AIFF,
 * and converted to AAC in an m4a, which every renderer and player reads.
 */
import type { Store, Voice } from "#contracts/plugins";
import { audioMs, checkLines, eachLineOnce, ffmpeg } from "#adapters/audio";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { hashJson } from "#core/hash";
import path from "node:path";
import { run } from "#core/exec";
import { tmpdir } from "node:os";
import { voiceNames } from "#adapters/say-voices";

interface SayOptions {
  /** A voice from `say -v '?'`, such as "Samantha". Default: the system's voice. */
  voice?: string;
}

/** What saying a line needs: a folder to work in, where clips go, and the voice. */
interface Saying {
  dir: string;
  id: string;
  store: Store;
  voice: string | null;
}

/** A stored clip of one line, and how long it plays. */
type Clip = Awaited<ReturnType<Voice["speak"]>>[number];

const AAC_BITRATE = "128k",
  NO_LINES = 0,
  /**
   * Refuses a voice the Mac doesn't have, which `say` would quietly swap for its own.
   * @param {string | null} voice - The voice asked for, or null for the system's.
   * @returns {Promise<void>} Resolves when the voice is installed.
   */
  checkVoice = async (voice: string | null): Promise<void> => {
    if (voice === null) {
      return;
    }
    const names = voiceNames(await run("say", ["-v", "?"]));
    if (!names.some((name) => name.toLowerCase() === voice.toLowerCase())) {
      throw new Error(`This Mac has no say voice called "${voice}". See the voices with: say -v '?'`);
    }
  },
  /**
   * The voice option for `say`, or none for the system's voice.
   * @param {string | null} voice - A voice name.
   * @returns {string[]} The arguments.
   */
  voiceArgs = (voice: string | null): string[] => {
    if (voice === null) {
      return [];
    }
    return ["-v", voice];
  },
  /**
   * Says one line to AIFF and converts it to m4a, in the work folder.
   * @param {Saying} saying - The work folder and the voice.
   * @param {string} name - The files' name, without extension.
   * @param {string} line - What to say.
   * @returns {Promise<string>} The m4a's path.
   */
  speakTo = async (saying: Saying, name: string, line: string): Promise<string> => {
    const text = path.join(saying.dir, `${name}.txt`),
      aiff = path.join(saying.dir, `${name}.aiff`),
      m4a = path.join(saying.dir, `${name}.m4a`);
    // Read from a file, so a line that starts with "-" is never taken for an option.
    await writeFile(text, line);
    await run("say", [...voiceArgs(saying.voice), "-o", aiff, "-f", text]);
    await ffmpeg(aiff, ["-c:a", "aac", "-b:a", AAC_BITRATE], m4a);
    return m4a;
  },
  /**
   * Says one line and stores it as voice/<hash of voice and text>.m4a.
   * @param {Saying} saying - The work folder, the store and the voice.
   * @param {string} line - What to say.
   * @returns {Promise<Clip>} The stored clip and how long it plays.
   */
  sayLine = async (saying: Saying, line: string): Promise<Clip> => {
    const name = hashJson({ text: line, voice: saying.id }),
      m4a = await speakTo(saying, name, line),
      // Measured before the store moves the file away.
      ms = await audioMs(m4a);
    return { asset: await saying.store.take(`voice/${name}.m4a`, m4a), ms };
  },
  /**
   * The voice of the Mac's `say` command.
   * @param {SayOptions} [options] - The voice to use; the system's voice when left out.
   * @returns {Voice} The voice, with id "say:<voice>" ("say:default" for the system's).
   */
  say = (options: SayOptions = {}): Voice => {
    const voice = options.voice ?? null,
      id = `say:${voice ?? "default"}`;
    return {
      id,
      speak: async (lines, store) => {
        checkLines(lines);
        if (lines.length === NO_LINES) {
          return [];
        }
        await checkVoice(voice);
        const dir = await mkdtemp(path.join(tmpdir(), "quentin-say-"));
        try {
          return await eachLineOnce(lines, async (line) => {
            const clip = await sayLine({ dir, id, store, voice }, line);
            return clip;
          });
        } finally {
          await rm(dir, { force: true, recursive: true });
        }
      },
    };
  };

export { say };
export type { SayOptions };
