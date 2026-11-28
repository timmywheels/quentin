/**
 * The README film's config: Quentin films its own GitHub repository in a browser window and
 * says how the film was made. With ELEVENLABS_API_KEY set, a stock ElevenLabs voice (Eric)
 * says it; without one, the Mac's own `say`.
 */
import { defineConfig, guide, noModel, plain, vtt } from "quentin";
import type { Voice } from "quentin";
import { browser } from "quentin/browser";
import { elevenlabs } from "quentin/elevenlabs";
import { ffmpeg } from "quentin/ffmpeg";
import { quentinOnQuentin } from "./scenarios/quentin-on-quentin";
import { say } from "quentin/say";

const ERIC = "cjVigY5qzO86Huf0OWal",
  /* GitHub's own layout at a laptop's size, so the window reads like a browser on one. */
  VIEWPORT = { height: 900, width: 1440 },
  /**
   * Eric, a stock ElevenLabs voice, when there is a key; the Mac's `say` without one.
   * @returns {Voice} The voice.
   */
  narrator = (): Voice => {
    // oxlint-disable-next-line node/no-process-env -- The key is a secret, so it comes from the environment, never the file.
    const apiKey = process.env.ELEVENLABS_API_KEY ?? "";
    if (apiKey === "") {
      return say();
    }
    return elevenlabs({ apiKey, voice: ERIC });
  };

export default defineConfig({
  brand: { name: "Quentin" },
  director: noModel(),
  preset: plain({ outro: { lines: ["github.com/timmywheels/quentin"] }, window: { title: true } }),
  renderers: [ffmpeg(), vtt(), guide()],
  scenarios: [quentinOnQuentin],
  surfaces: { browser: () => browser({ viewport: VIEWPORT }) },
  voice: narrator(),
});
