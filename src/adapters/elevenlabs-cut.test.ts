import { describe, expect, it } from "vitest";
import { cutPoints } from "#adapters/elevenlabs-cut";

describe(cutPoints, () => {
  it("cuts halfway through each pause, from the start of the take to its end", () => {
    expect.assertions(1);
    // "Hi. Go." with "Hi." said from 0.1 to 0.5s and "Go." from 1.1 to 1.5s.
    const alignment = {
      character_end_times_seconds: [0.2, 0.4, 0.5, 1.1, 1.2, 1.4, 1.5],
      character_start_times_seconds: [0.1, 0.2, 0.4, 0.5, 1.1, 1.2, 1.4],
      characters: ["H", "i", ".", " ", "G", "o", "."],
    };
    expect(cutPoints(["Hi.", "Go."], alignment, 2)).toStrictEqual([
      { from: 0, to: 0.8 },
      { from: 0.8, to: 2 },
    ]);
  }, 1000);

  it("cuts at the right place after a line holding an emoji, timed as one character", () => {
    expect.assertions(1);
    // "Hi 👋 Next": ElevenLabs times the wave as one character, though the text counts it as two code units.
    const characters = ["H", "i", " ", "👋", " ", "N", "e", "x", "t"],
      alignment = {
        character_end_times_seconds: characters.map((_character, index) => (index + 1) / 10),
        character_start_times_seconds: characters.map((_character, index) => index / 10),
        characters,
      };
    // The wave ends at 0.4s and "Next" starts at 0.5s: the cut is between them.
    expect(cutPoints(["Hi 👋", "Next"], alignment, 1)).toStrictEqual([
      { from: 0, to: 0.45 },
      { from: 0.45, to: 1 },
    ]);
  }, 1000);

  it("gives a single line the whole take", () => {
    expect.assertions(1);
    expect(cutPoints(["Hi."], { character_end_times_seconds: [0.2, 0.4, 0.5], character_start_times_seconds: [0.1, 0.2, 0.4], characters: ["H", "i", "."] }, 1.5)).toStrictEqual([
      { from: 0, to: 1.5 },
    ]);
  }, 1000);
});
