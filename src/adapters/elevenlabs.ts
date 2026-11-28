/**
 * ElevenLabs as a Voice. Every line is said in one take, so pitch and pace carry from line
 * to line as one person speaking, then the take is cut into a clip per line at the pauses
 * between them, using the character timestamps ElevenLabs returns with the audio.
 */
import type { Alignment, Span } from "#adapters/elevenlabs-cut";
import type { Store, Voice } from "#contracts/plugins";
import { audioMs, checkLines, eachLineOnce, ffmpeg } from "#adapters/audio";
import { cutPoints, takeText } from "#adapters/elevenlabs-cut";
import { isNumbers, isStrings, sendJson } from "#adapters/http";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { fieldsOf } from "#core/json";
import { hashJson } from "#core/hash";
import path from "node:path";
import { tmpdir } from "node:os";

/**
 * How the voice says it, as ElevenLabs' voice settings; any left out keep the voice's own.
 * Lower `stability` and higher `style` sound livelier; `speed` runs from 0.7 to 1.2.
 */
interface VoiceSettings {
  similarityBoost?: number;
  speed?: number;
  stability?: number;
  style?: number;
  useSpeakerBoost?: boolean;
}

interface ElevenLabsOptions {
  apiKey: string;
  /** How the voice says it; left out, the voice's own settings. */
  settings?: VoiceSettings;
  /** An ElevenLabs voice id. */
  voice: string;
}

/** What cutting a clip needs: the take on disk, a folder to work in, where clips go, and the voice id. */
interface Cutting {
  dir: string;
  id: string;
  store: Store;
  take: string;
}

/** A stored clip of one line, and how long it plays. */
type Clip = Awaited<ReturnType<Voice["speak"]>>[number];

const DECIMALS = 3,
  ENDPOINT = "https://api.elevenlabs.io/v1/text-to-speech",
  MODEL = "eleven_multilingual_v2",
  /* LAME's variable bit rate scale, 0 best to 9 smallest: 2 is transparent for speech. */
  MP3_QUALITY = "2",
  MS_PER_SECOND = 1000,
  NO_LINES = 0,
  NO_SETTINGS = 0,
  OUTPUT_FORMAT = "mp3_44100_128",
  START = 0,
  /**
   * Cuts one line's clip out of the take into the work folder.
   * @param {Cutting} where - The take, a work folder, the store and the voice id.
   * @param {string} name - The clip's file name, without extension.
   * @param {Span} span - Where the line is in the take.
   * @returns {Promise<string>} The clip's path.
   */
  cut = async (where: Cutting, name: string, span: Span): Promise<string> => {
    const file = path.join(where.dir, `${name}.mp3`);
    await ffmpeg(where.take, ["-ss", span.from.toFixed(DECIMALS), "-to", span.to.toFixed(DECIMALS), "-c:a", "libmp3lame", "-q:a", MP3_QUALITY], file);
    return file;
  },
  /**
   * Cuts one line's clip out of the take, measures it and stores it as
   * voice/<hash of voice and text>.mp3.
   * @param {Cutting} where - The take, a work folder, the store and the voice id.
   * @param {string} line - The line.
   * @param {Span} span - Where it is in the take.
   * @returns {Promise<Clip>} The stored clip and how long it plays.
   */
  cutClip = async (where: Cutting, line: string, span: Span): Promise<Clip> => {
    const name = hashJson({ text: line, voice: where.id }),
      file = await cut(where, name, span),
      // Measured before the store moves the file away.
      ms = await audioMs(file);
    return { asset: await where.store.take(`voice/${name}.mp3`, file), ms };
  },
  /**
   * Cuts the take into a stored clip per line.
   * @param {Cutting} where - The take, a work folder, the store and the voice id.
   * @param {string[]} lines - The lines, in the order said.
   * @param {Alignment} alignment - The take's character timestamps.
   * @returns {Promise<Clip[]>} A clip per line.
   */
  cutTake = async (where: Cutting, lines: string[], alignment: Alignment): Promise<Clip[]> => {
    const spans = cutPoints(lines, alignment, (await audioMs(where.take)) / MS_PER_SECOND);
    return eachLineOnce(lines, async (line, index) => {
      const clip = await cutClip(where, line, spans[index] ?? { from: START, to: START });
      return clip;
    });
  },
  /**
   * Reads the alignment from a with-timestamps response, refusing any other shape.
   * @param {unknown} body - The parsed response.
   * @returns {{ alignment: Alignment; audio: Buffer }} The take's audio and timing.
   */
  readTake = (body: unknown): { alignment: Alignment; audio: Buffer } => {
    const { alignment, audio_base64: audio } = fieldsOf(body),
      { characters, character_end_times_seconds: ends, character_start_times_seconds: starts } = fieldsOf(alignment);
    if (typeof audio !== "string" || !isStrings(characters) || !isNumbers(starts) || !isNumbers(ends)) {
      throw new Error("ElevenLabs answered without audio and character timestamps.");
    }
    return {
      alignment: { character_end_times_seconds: ends, character_start_times_seconds: starts, characters },
      audio: Buffer.from(audio, "base64"),
    };
  },
  /**
   * The settings as ElevenLabs names them, in name order, leaving out any not given.
   * @param {VoiceSettings} settings - The settings.
   * @returns {Record<string, boolean | number>} ElevenLabs' `voice_settings`.
   */
  voiceSettings = (settings: VoiceSettings): Record<string, boolean | number> => ({
    ...(typeof settings.similarityBoost === "number" && { similarity_boost: settings.similarityBoost }),
    ...(typeof settings.speed === "number" && { speed: settings.speed }),
    ...(typeof settings.stability === "number" && { stability: settings.stability }),
    ...(typeof settings.style === "number" && { style: settings.style }),
    ...(typeof settings.useSpeakerBoost === "boolean" && { use_speaker_boost: settings.useSpeakerBoost }),
  }),
  /**
   * Asks ElevenLabs to say the text in one take, with character timestamps.
   * @param {ElevenLabsOptions} options - The key and voice.
   * @param {string} text - Every line, joined.
   * @returns {Promise<{ alignment: Alignment; audio: Buffer }>} The take.
   */
  requestTake = async (options: ElevenLabsOptions, text: string): Promise<{ alignment: Alignment; audio: Buffer }> => {
    const settings = options.settings && { voice_settings: voiceSettings(options.settings) },
      take = readTake(
      await sendJson({
        init: {
          body: JSON.stringify({ model_id: MODEL, text, ...settings }),
          headers: { "content-type": "application/json", "xi-api-key": options.apiKey },
          method: "POST",
        },
        url: `${ENDPOINT}/${encodeURIComponent(options.voice)}/with-timestamps?output_format=${OUTPUT_FORMAT}`,
        vendor: "ElevenLabs",
      }),
    );
    if (take.alignment.characters.join("") !== text) {
      throw new Error("ElevenLabs timed different text than it was sent, so the take can't be cut into lines.");
    }
    return take;
  },
  /**
   * The voice's id: the voice, and its settings when it has any, since the same voice said
   * another way is another recording and must never reuse a clip.
   * @param {ElevenLabsOptions} options - The voice and its settings.
   * @returns {string} "elevenlabs:<voice>", then "?<setting>=<value>&..." in name order.
   */
  voiceId = (options: ElevenLabsOptions): string => {
    const set = Object.entries(voiceSettings(options.settings ?? {})),
      base = `elevenlabs:${options.voice}`;
    if (set.length === NO_SETTINGS) {
      return base;
    }
    return `${base}?${set.map(([name, value]) => `${name}=${String(value)}`).join("&")}`;
  },
  /**
   * ElevenLabs as a Voice.
   * @param {ElevenLabsOptions} options - The API key, the voice to speak in and how.
   * @returns {Voice} The voice, with id "elevenlabs:<voice>", followed by its settings when it has any.
   */
  elevenlabs = (options: ElevenLabsOptions): Voice => {
    const id = voiceId(options);
    return {
      id,
      speak: async (lines, store) => {
        checkLines(lines);
        if (lines.length === NO_LINES) {
          return [];
        }
        const take = await requestTake(options, takeText(lines)),
          dir = await mkdtemp(path.join(tmpdir(), "quentin-elevenlabs-")),
          file = path.join(dir, "take.mp3");
        try {
          await writeFile(file, take.audio);
          return await cutTake({ dir, id, store, take: file }, lines, take.alignment);
        } finally {
          await rm(dir, { force: true, recursive: true });
        }
      },
    };
  };

export { elevenlabs };
export type { ElevenLabsOptions, VoiceSettings };
