/**
 * What the narrate tests share: the add-customer timeline with an authored line and a failed
 * step, a writer that answers from a list and keeps what it was asked, and a context.
 */
import type { ActionEvent, Timeline, TimelineEvent } from "#formats/timeline";
import type { WriteRequest, Writer } from "#contracts/models";
import type { PassContext } from "#contracts/plugins";
import { folderStore } from "#core/store";
import os from "node:os";
import path from "node:path";
import { timeline } from "#formats/examples/add-customer";

/** A writer that gives scripted answers in turn and remembers each request. */
interface ScriptedWriter extends Writer {
  readonly requests: WriteRequest[];
}

const AUTHORED = "Name and phone number are all you need.",
  PREVIOUS = 1,
  /**
   * Changes one action of the example timeline.
   * @param {TimelineEvent} event - An event.
   * @param {string} id - The action to change.
   * @param {Partial<ActionEvent>} change - What to change on it.
   * @returns {TimelineEvent} The event, changed when it is that action.
   */
  changed = (event: TimelineEvent, id: string, change: Partial<ActionEvent>): TimelineEvent => {
    if (event.kind === "action" && event.id === id) {
      return { ...event, ...change };
    }
    return event;
  },
  /**
   * A context for narrating, with its log kept. Narration stores nothing, so the store's
   * folder is never written.
   * @param {string[]} logged - Where log lines go.
   * @param {Writer} writer - The writer, when the test has one.
   * @returns {PassContext} The context.
   */
  narrationContext = (logged: string[], writer?: Writer): PassContext => {
    const context: PassContext = {
      audience: "external",
      brand: { name: "Acme Labs" },
      log: (message) => {
        logged.push(message);
      },
      store: folderStore(path.join(os.tmpdir(), "quentin-narrate-never-written")),
    };
    if (writer) {
      return { ...context, writer };
    }
    return context;
  },
  /**
   * A writer that answers from a list, one answer per request.
   * @param {string[]} answers - What it says, in turn.
   * @returns {ScriptedWriter} The writer.
   */
  scriptedWriter = (answers: readonly string[]): ScriptedWriter => {
    const requests: WriteRequest[] = [];
    return {
      call: async () => {
        await Promise.resolve();
        throw new Error("Narration only writes.");
      },
      model: "scripted-writer",
      requests,
      write: async (request) => {
        requests.push(request);
        await Promise.resolve();
        return answers[requests.length - PREVIOUS] ?? "";
      },
    };
  },
  /**
   * The example timeline with the scenario's line on a2 and a3 (typing the phone) failed.
   * @returns {Timeline} The timeline.
   */
  storyTimeline = (): Timeline => ({
    ...timeline,
    events: timeline.events
      .map((event) => changed(event, "a2", { say: AUTHORED }))
      .map((event) => changed(event, "a3", { error: "Phone field was hidden", ok: false })),
  });

export { AUTHORED, narrationContext, scriptedWriter, storyTimeline };
