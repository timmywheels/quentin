/**
 * Where to cut an ElevenLabs take into lines, from the character timestamps it returns.
 * Internal to the ElevenLabs adapter: it is here, not in elevenlabs.ts, so the test can
 * reach it without it being part of `quentin/elevenlabs`.
 */

/** When each character of the take starts and ends, in seconds. */
interface Alignment {
  characters: string[];
  character_end_times_seconds: number[];
  character_start_times_seconds: number[];
}

/** Where one line's clip starts and ends in the take, in seconds. */
interface Span {
  from: number;
  to: number;
}

const SEPARATOR = " ",
  HALF = 2,
  START = 0,
  NEXT = 1,
  /**
   * The text of a take: the lines joined the way `cutPoints` expects.
   * @param {string[]} lines - The lines, in the order said.
   * @returns {string} One text to say in one take.
   */
  takeText = (lines: string[]): string => lines.join(SEPARATOR),
  /**
   * Which alignment entry holds each UTF-16 code unit of the take's text. ElevenLabs may give
   * an emoji or other astral character as one entry, where the text counts two code units,
   * so offsets into the text can't index the alignment directly.
   * @param {Alignment} alignment - The take's character timestamps.
   * @returns {number[]} For each code unit of the text, its entry's index.
   */
  entriesByOffset = (alignment: Alignment): number[] =>
    alignment.characters.flatMap((character, index) => Array.from({ length: character.length }, () => index)),
  /**
   * Where to cut a take into lines: each cut halfway through the pause between two lines,
   * so each clip keeps half the pause on either side and clips laid end to end sound like
   * the take.
   * @param {string[]} lines - The lines, as joined by `takeText` into the take.
   * @param {Alignment} alignment - The take's character timestamps.
   * @param {number} seconds - How long the take plays.
   * @returns {Span[]} One span per line, end to end from 0 to `seconds`.
   */
  cutPoints = (lines: string[], alignment: Alignment, seconds: number): Span[] => {
    const entryAt = entriesByOffset(alignment),
      firsts = lines.map((_line, index) => takeText(lines.slice(START, index)).length + Math.min(index, NEXT) * SEPARATOR.length),
      starts = firsts.map((first) => alignment.character_start_times_seconds[entryAt[first] ?? Number.NaN] ?? START),
      ends = firsts.map((first, index) => alignment.character_end_times_seconds[entryAt[first + (lines[index]?.length ?? NEXT) - NEXT] ?? Number.NaN] ?? seconds),
      cuts = [START, ...starts.slice(NEXT).map((start, index) => ((ends[index] ?? start) + start) / HALF), seconds];
    return lines.map((_line, index) => ({ from: cuts[index] ?? START, to: cuts[index + NEXT] ?? seconds }));
  };

export { cutPoints, takeText };
export type { Alignment, Span };
