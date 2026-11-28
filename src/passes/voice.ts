/**
 * The voice pass: records the script's lines. Every line still to be said goes to the voice
 * in one take, so they sound like one person in one sitting; a line this voice already said
 * keeps its recording, and a line another voice said, whose words were edited since, or whose
 * clip is gone from the store, is recorded again.
 */
import type { Line, Script } from "#formats/script";
import type { Pass, Store, Voice } from "#contracts/plugins";
import { access } from "node:fs/promises";

const NAME = "voice",
  VERSION = 1,
  NOTHING = 0,
  /**
   * Whether a line's clip is still in the store: a deleted voice/ folder takes the clips but
   * leaves the script pointing at them.
   * @param {Line} line - A script line.
   * @param {Store} store - Where its clip is kept.
   * @returns {Promise<boolean>} True when it has a clip that can be read.
   */
  clipThere = async (line: Line, store: Store): Promise<boolean> => {
    if (!line.audio) {
      return false;
    }
    try {
      await access(store.path(line.audio.asset));
      return true;
    } catch {
      return false;
    }
  },
  /**
   * The lines that still need saying by this voice.
   * @param {Script} script - The script.
   * @param {Voice} speaker - The voice.
   * @param {Store} store - Where the clips are kept.
   * @returns {Promise<Line[]>} The lines with no recording, one by another voice, one of other words, or one whose clip is gone.
   */
  unsaid = async (script: Script, speaker: Voice, store: Store): Promise<Line[]> => {
    const there = await Promise.all(
      script.lines.map(async (line) => {
        const found = await clipThere(line, store);
        return found;
      }),
    );
    return script.lines.filter((line, index) => line.audio?.voice !== speaker.id || line.audio.text !== line.text || there[index] !== true);
  },
  /**
   * Records the lines still to be said and puts each clip on its line.
   * @param {Script} script - The script.
   * @param {Line[]} todo - Its lines still to be said.
   * @param {{ speaker: Voice; store: Store }} by - The voice, and where the clips go.
   * @returns {Promise<Script>} The script with every line recorded.
   */
  record = async (script: Script, todo: readonly Line[], by: { speaker: Voice; store: Store }): Promise<Script> => {
    const { speaker, store } = by,
      clips = await speaker.speak(todo.map((line) => line.text), store);
    if (clips.length !== todo.length) {
      throw new Error(`The voice ${speaker.id} gave back ${String(clips.length)} clips for ${String(todo.length)} lines.`);
    }
    return {
      ...script,
      lines: script.lines.map((line) => {
        const clip = clips[todo.indexOf(line)];
        if (!clip) {
          return line;
        }
        return { ...line, audio: { asset: clip.asset, ms: clip.ms, text: line.text, voice: speaker.id } };
      }),
    };
  },
  /**
   * Gives every line of the script a recording by the context's voice. With no voice, or
   * nothing left to say, the build passes through unchanged.
   * @returns {Pass} The pass.
   */
  voice = (): Pass => ({
    name: NAME,
    run: async (build, context) => {
      const { script } = build,
        speaker = context.voice,
        todo = script && speaker && (await unsaid(script, speaker, context.store));
      if (!script || !speaker || !todo || todo.length === NOTHING) {
        return build;
      }
      context.log(`${NAME}: saying ${String(todo.length)} lines as ${speaker.id}`);
      return { ...build, script: await record(script, todo, { speaker, store: context.store }) };
    },
    uses: ["voice"],
    version: VERSION,
  });

export { voice };
