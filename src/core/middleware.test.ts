import type { Decision, Middleware, Performed, Turn } from "#contracts/plugins";
import { describe, expect, it } from "vitest";
import { eventOf, fakeDirector, turnWith } from "#core/run-fixture";
import { fallback, retry, trace } from "#core/middleware";
import type { Action } from "#formats/timeline";

const ADD: Action = { kind: "click", target: { name: "Add customer", role: "button" } },
  BACKUP: Decision = { evidence: "the backup decided", kind: "done" },
  PERFORMED: Performed = { pointer: { left: 5, top: 5 } },
  /**
   * Runs one action through a middleware's act, onto a surface that fails a number of times first.
   * @param {Middleware} middleware - The middleware.
   * @param {number} failures - How many tries fail before one works.
   * @param {number[]} tries - Where each try is counted.
   * @returns {Promise<Performed>} What the surface reported.
   */
  actThrough = async (middleware: Middleware, failures: number, tries: number[]): Promise<Performed> => {
    if (!middleware.act) {
      throw new Error(`${middleware.name} has no act.`);
    }
    const performed = await middleware.act(ADD, turnWith(), async () => {
      tries.push(tries.length + 1);
      if (tries.length <= failures) {
        throw new Error(`Try ${String(tries.length)} missed.\nat surface.ts:1`);
      }
      const reported = await Promise.resolve(PERFORMED);
      return reported;
    });
    return performed;
  },
  /**
   * A decision to click Add, as sure as the judge was.
   * @param {number} probability - How sure.
   * @returns {Decision} The decision.
   */
  addAt = (probability: number): Decision => ({
    action: ADD,
    by: { kind: "judge", model: "fake-judge" },
    judgment: { answer: "click Add", model: "fake-judge", probability, question: "What next?" },
    kind: "act",
    why: "add",
  }),
  /**
   * Runs one decision through a middleware's decide.
   * @param {Middleware} middleware - The middleware.
   * @param {Decision} decision - What the director behind it decides.
   * @param {Turn} turn - The turn.
   * @returns {Promise<Decision>} What comes out.
   */
  decideThrough = async (middleware: Middleware, decision: Decision, turn: Turn = turnWith()): Promise<Decision> => {
    if (!middleware.decide) {
      throw new Error(`${middleware.name} has no decide.`);
    }
    const decided = await middleware.decide(turn, async () => {
      const decisionBehind = await Promise.resolve(decision);
      return decisionBehind;
    });
    return decided;
  };

describe(fallback, () => {
  it("hands the turn to the backup when the judge is unsure", async () => {
    expect.assertions(2);
    const middleware = fallback(fakeDirector(() => BACKUP));
    await expect(decideThrough(middleware, addAt(0.4))).resolves.toStrictEqual(BACKUP);
    await expect(decideThrough(middleware, addAt(0.5))).resolves.toStrictEqual(addAt(0.5));
  }, 1000);

  it("takes its threshold from below, and lets decisions with no judgment through", async () => {
    expect.assertions(2);
    const strict = fallback(fakeDirector(() => BACKUP), { below: 0.95 }),
      middleware = fallback(fakeDirector(() => BACKUP)),
      unjudged: Decision = { action: ADD, by: { kind: "human" }, kind: "act", why: "add" };
    await expect(decideThrough(strict, addAt(0.9))).resolves.toStrictEqual(BACKUP);
    await expect(decideThrough(middleware, unjudged)).resolves.toStrictEqual(unjudged);
  }, 1000);

  it("asks the backup when the first director is stuck, and keeps the first stuck reason when the backup is stuck too", async () => {
    expect.assertions(2);
    const helped = fallback(fakeDirector(() => BACKUP)),
      lost = fallback(fakeDirector(() => ({ kind: "stuck", reason: "the backup is lost too" })));
    await expect(decideThrough(helped, { kind: "stuck", reason: "The judge found nothing to do next at /customers." })).resolves.toStrictEqual(BACKUP);
    await expect(decideThrough(lost, { kind: "stuck", reason: "lost" })).resolves.toStrictEqual({ kind: "stuck", reason: "lost" });
  }, 1000);

  it("hands the turn to the backup when the decision repeats the last two actions", async () => {
    expect.assertions(2);
    const twice = turnWith({ history: [eventOf(ADD), eventOf(ADD, { id: "a2" })] }),
      once = turnWith({ history: [eventOf({ kind: "scroll", pixels: 600 }), eventOf(ADD, { id: "a2" })] }),
      middleware = fallback(fakeDirector(() => BACKUP));
    await expect(decideThrough(middleware, addAt(0.9), twice)).resolves.toStrictEqual(BACKUP);
    await expect(decideThrough(middleware, addAt(0.9), once)).resolves.toStrictEqual(addAt(0.9));
  }, 1000);
});

describe(retry, () => {
  it("tries a missed action again, twice by default", async () => {
    expect.assertions(2);
    const tries: number[] = [];
    await expect(actThrough(retry(), 2, tries)).resolves.toStrictEqual(PERFORMED);
    expect(tries).toStrictEqual([1, 2, 3]);
  }, 1000);

  it("gives up after its tries and throws the last error", async () => {
    expect.assertions(2);
    const tries: number[] = [];
    await expect(actThrough(retry({ times: 1 }), 5, tries)).rejects.toThrow("Try 2 missed.");
    expect(tries).toStrictEqual([1, 2]);
  }, 1000);
});

describe(trace, () => {
  it("logs each decision with how sure it was, and each action as it is done", async () => {
    expect.assertions(3);
    const logged: string[] = [],
      traced = trace((message) => {
        logged.push(message);
      });
    await expect(decideThrough(traced, addAt(0.94))).resolves.toStrictEqual(addAt(0.94));
    await expect(actThrough(traced, 0, [])).resolves.toStrictEqual(PERFORMED);
    expect(logged).toStrictEqual(['Next: click button "Add customer", to add (fake-judge, 0.94)', 'Doing: click button "Add customer"']);
  }, 1000);

  it("logs a failed action's first line and still throws", async () => {
    expect.assertions(3);
    const logged: string[] = [],
      traced = trace((message) => {
        logged.push(message);
      });
    await expect(actThrough(traced, 1, [])).rejects.toThrow("Try 1 missed.");
    await expect(decideThrough(traced, { evidence: "Omar is listed", kind: "done" })).resolves.toStrictEqual({ evidence: "Omar is listed", kind: "done" });
    expect(logged).toStrictEqual(['Doing: click button "Add customer"', "Failed: Try 1 missed.", "Done: Omar is listed"]);
  }, 1000);
});
