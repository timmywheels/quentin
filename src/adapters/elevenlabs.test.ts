import { HttpResponse, http } from "msw";
import { describe, expect, it, onTestFinished } from "vitest";
import { elevenlabs } from "#adapters/elevenlabs";
import { setupServer } from "msw/node";
import { tempStore } from "#core/temp.fixture";

interface Seen {
  body: unknown;
  headers: Record<string, string>;
  url: string;
}

const VOICE_URL = "https://api.elevenlabs.io/v1/text-to-speech/:voice/with-timestamps",
  /* Fakes ElevenLabs for one test, answering every request with one body and status. */
  answer = (body: Record<string, unknown>, status = 200): Seen[] => {
    const seen: Seen[] = [],
      server = setupServer(
        http.post(VOICE_URL, async ({ request }) => {
          seen.push({ body: await request.json(), headers: Object.fromEntries(request.headers), url: request.url });
          return HttpResponse.json(body, { headers: { "retry-after": "0" }, status });
        }),
      );
    server.listen({ onUnhandledRequest: "error" });
    onTestFinished(() => {
      server.close();
    });
    return seen;
  },
  voice = elevenlabs({ apiKey: "eleven-key", voice: "voice123" });

describe(elevenlabs, () => {
  it("asks for every line in one take with character timestamps", { timeout: 5000 }, async () => {
    expect.hasAssertions();
    const seen = answer({ alignment: { character_end_times_seconds: [0.1], character_start_times_seconds: [0], characters: ["X"] }, audio_base64: "" }),
      store = await tempStore();
    // The timestamps don't match the text, so it stops before cutting: no ffmpeg needed.
    await expect(voice.speak(["Open the list.", "Add a customer."], store)).rejects.toThrow(
      "ElevenLabs timed different text than it was sent, so the take can't be cut into lines.",
    );
    expect(seen[0]?.url).toBe("https://api.elevenlabs.io/v1/text-to-speech/voice123/with-timestamps?output_format=mp3_44100_128");
    expect(seen[0]?.headers).toMatchObject({ "content-type": "application/json", "xi-api-key": "eleven-key" });
    expect(seen[0]?.body).toStrictEqual({ model_id: "eleven_multilingual_v2", text: "Open the list. Add a customer." });
  });

  it("is identified by its voice, so another voice is another recording", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(voice.id).toBe("elevenlabs:voice123");
  });

});

describe("elevenlabs voice settings", () => {
  it("sends the voice settings it is given, and only those", { timeout: 5000 }, async () => {
    expect.assertions(2);
    const seen = answer({ alignment: { character_end_times_seconds: [0.1], character_start_times_seconds: [0], characters: ["X"] }, audio_base64: "" }),
      livelier = elevenlabs({ apiKey: "eleven-key", settings: { speed: 1.1, stability: 0.5, style: 0.2 }, voice: "voice123" });
    await expect(livelier.speak(["Open the list."], await tempStore())).rejects.toThrow("ElevenLabs timed different text");
    expect(seen[0]?.body).toStrictEqual({ model_id: "eleven_multilingual_v2", text: "Open the list.", voice_settings: { speed: 1.1, stability: 0.5, style: 0.2 } });
  });

  it("is identified by its settings too, so the same voice said another way is another recording", { timeout: 1000 }, () => {
    expect.hasAssertions();
    const livelier = elevenlabs({ apiKey: "eleven-key", settings: { similarityBoost: 0.75, speed: 1.1, stability: 0.5, style: 0.2, useSpeakerBoost: true }, voice: "voice123" }),
      faster = elevenlabs({ apiKey: "eleven-key", settings: { speed: 1.1 }, voice: "voice123" });
    expect(livelier.id).toBe("elevenlabs:voice123?similarity_boost=0.75&speed=1.1&stability=0.5&style=0.2&use_speaker_boost=true");
    expect(faster.id).toBe("elevenlabs:voice123?speed=1.1");
    expect(elevenlabs({ apiKey: "eleven-key", settings: {}, voice: "voice123" }).id).toBe(voice.id);
  });
});

describe("elevenlabs saying lines", () => {

  it("says nothing, and calls nothing, for no lines", { timeout: 5000 }, async () => {
    expect.assertions(1);
    await expect(voice.speak([], await tempStore())).resolves.toStrictEqual([]);
  });

  it("refuses an empty line", { timeout: 5000 }, async () => {
    expect.assertions(1);
    await expect(voice.speak(["Open the list.", " "], await tempStore())).rejects.toThrow("Line 2 is empty: there is nothing to say.");
  });

  it("passes on ElevenLabs' reason for refusing", { timeout: 5000 }, async () => {
    expect.assertions(2);
    const seen = answer({ detail: { message: "Invalid API key", status: "invalid_api_key" } }, 401);
    await expect(voice.speak(["Open the list."], await tempStore())).rejects.toThrow("ElevenLabs answered 401: invalid_api_key: Invalid API key");
    expect(seen).toHaveLength(1);
  });

  it("refuses a response without audio and timestamps", { timeout: 5000 }, async () => {
    expect.assertions(1);
    answer({ audio_base64: "AAAA" });
    await expect(voice.speak(["Open the list."], await tempStore())).rejects.toThrow("ElevenLabs answered without audio and character timestamps.");
  });
});
