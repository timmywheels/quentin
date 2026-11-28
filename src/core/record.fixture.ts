/**
 * What the recorder's tests share: the customer screens a fake surface shows, a scenario on
 * them, and a way to record it with a fresh store and a log of its own.
 */
import type { Action, Control, DecidedBy, Timeline, TimelineEvent } from "#formats/timeline";
import { control, fakeDirector, fakeSurface } from "#core/run-fixture";
import type { FakeSurface } from "#core/run-fixture";
import type { RecordOptions } from "#core/record";
import type { Scenario } from "#formats/scenario";
import { record } from "#core/record";
import { tempStore } from "#core/temp.fixture";

/** What a test checks of one recorded action. */
interface Summary {
  before: string;
  by: DecidedBy;
  error: string | null;
  id: string;
  ok: boolean;
}

const SECOND_ROW = 1,
  ADD: Action = { kind: "click", target: { name: "Add customer", role: "button" } },
  NAME: Action = { kind: "type", target: { name: "Name", role: "textbox" }, text: "Omar" },
  SAVE: Action = { kind: "click", target: { name: "Save", role: "button" } },
  scenario: Scenario = { goal: "Add Omar as a customer", id: "add-customer", outcome: "Omar is in the list", start: "/customers", surface: "fake", title: "Add a customer" },
  /**
   * A customer list with an add button (and a delete button nobody should press), then a form once Add is clicked.
   * @param {Action[]} performed - What the surface has done so far.
   * @returns {{ controls: Control[]; where: string }} The screen.
   */
  customers = (performed: readonly Action[]): { controls: Control[]; where: string } => {
    if (performed.includes(ADD)) {
      return { controls: [control("textbox", "Name"), control("button", "Save", SECOND_ROW)], where: "/customers/new" };
    }
    return { controls: [control("button", "Add customer"), control("button", "Delete all", SECOND_ROW)], where: "/customers" };
  },
  /**
   * Records with a fake surface on the customer screens and a fresh store, unless the test says otherwise.
   * @param {Partial<RecordOptions>} overrides - What this test changes.
   * @param {FakeSurface} fake - The surface to record with.
   * @param {string[]} logged - Where the log goes.
   * @returns {Promise<Timeline>} The timeline.
   */
  recordWith = async (overrides: Partial<RecordOptions>, fake: FakeSurface = fakeSurface({ shows: customers }), logged: string[] = []): Promise<Timeline> =>
    record({
      director: fakeDirector(() => ({ evidence: "Omar is listed", kind: "done" })),
      log: (message) => {
        logged.push(message);
      },
      recordedAt: "2026-10-20T09:00:00.000Z",
      scenario,
      store: await tempStore(),
      surface: fake.surface,
      ...overrides,
    }),
  /**
   * Picks the fields a test checks from each action.
   * @param {TimelineEvent[]} events - A timeline's events.
   * @returns {Summary[]} One summary per action.
   */
  summary = (events: readonly TimelineEvent[]): Summary[] =>
    events.flatMap((event) => {
      if (event.kind !== "action") {
        return [];
      }
      return [{ before: event.before, by: event.by, error: event.error ?? null, id: event.id, ok: event.ok }];
    });

export { ADD, NAME, SAVE, customers, recordWith, scenario, summary };
