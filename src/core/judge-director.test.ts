import type { Answer, Question } from "#contracts/models";
import { control, eventOf, fakeJudge, turnWith } from "#core/run-fixture";
import { describe, expect, it } from "vitest";
import type { Turn } from "#contracts/plugins";
import { judgeDirector } from "#core/judge-director";

type Shown = Parameters<typeof fakeJudge>[1];

const FORM = { controls: [control("textbox", "Name"), control("button", "Save", 1), control("link", "Delete account", 2)], screenshot: { path: "s.png", sha256: "0" }, text: "a form", where: "/customers/new" },
  ON_FORM = turnWith({ never: [/delete/iu], screen: FORM, values: { name: "Omar" } }),
  NOT_YET: Answer<Question> = { probability: 0.9, value: false },
  /**
   * A choice answer, sure of its pick to a given degree.
   * @param {string} value - The option picked.
   * @param {number} probability - How sure.
   * @returns {Answer<Question>} The answer.
   */
  choice = (value: string, probability: number): Answer<Question> => ({ probabilities: { [value]: probability }, value }),
  /**
   * Asks a judge director for one decision, with a judge that gives these answers.
   * @param {Record<string, Answer<Question>>} answers - The judge's answers.
   * @param {Turn} turn - The turn.
   * @param {Shown} shown - Where the judge keeps what it was asked.
   * @returns {Promise<unknown>} The decision.
   */
  decideWith = async (answers: Record<string, Answer<Question>>, turn: Turn = ON_FORM, shown: Shown = []): Promise<unknown> => {
    const decision = await judgeDirector(fakeJudge(() => answers, shown)).decide(turn);
    return decision;
  };

describe("judgeDirector: the questions", () => {
  it("offers the screen's controls in one choice: fields typed into, others clicked, never-listed left out, then scrolling", async () => {
    expect.assertions(1);
    const shown: Shown = [];
    await decideWith({ done: NOT_YET, next: choice("c2", 0.9) }, ON_FORM, shown);
    expect(shown[0]?.questions).toStrictEqual({
      done: { ask: "Is this on screen now: Omar is in the customer list", type: "boolean" },
      next: { ask: "Which step comes next, towards this goal: Add a customer called Omar", options: { c1: 'type into textbox "Name"', c2: 'click button "Save"', c3: "scroll down" }, type: "choice" },
      value: { ask: "Which of these values should be typed?", options: { name: '"Omar" (name)' }, type: "choice" },
    });
  }, 1000);

  it("offers no typing without values to type, and no scrolling when the surface can't", async () => {
    expect.assertions(1);
    const shown: Shown = [];
    await decideWith({ done: NOT_YET, next: choice("c1", 0.9) }, { ...ON_FORM, actions: ["click", "type"], values: {} }, shown);
    expect(shown[0]?.questions).toStrictEqual({
      done: { ask: "Is this on screen now: Omar is in the customer list", type: "boolean" },
      next: { ask: "Which step comes next, towards this goal: Add a customer called Omar", options: { c1: 'click button "Save"' }, type: "choice" },
    });
  }, 1000);

  it("shows the judge the goal, the screen and what was done so far, failures included", async () => {
    expect.assertions(1);
    const shown: Shown = [],
      history = [eventOf({ kind: "click", target: { name: "Add customer", role: "button" } }), eventOf({ key: "Enter", kind: "press" }, { error: "Nothing focused", ok: false })];
    await decideWith({ done: NOT_YET, next: choice("c2", 0.9) }, { ...ON_FORM, history }, shown);
    expect(shown[0]?.state).toStrictEqual({
      done: ['click button "Add customer"', "press Enter (failed: Nothing focused)"],
      goal: "Add a customer called Omar",
      outcome: "Omar is in the customer list",
      screen: "a form",
      where: "/customers/new",
    });
  }, 1000);
});

describe("judgeDirector: the decision", () => {
  it("types the value the judge chose, as sure as the less sure of its two picks, and records the judgment", async () => {
    expect.assertions(1);
    await expect(decideWith({ done: NOT_YET, next: choice("c1", 0.9), value: choice("name", 0.7) })).resolves.toStrictEqual({
      action: { kind: "type", target: { name: "Name", nth: 0, role: "textbox" }, text: "Omar" },
      by: { kind: "judge", model: "fake-judge" },
      judgment: { answer: 'type "Omar" into textbox "Name"', model: "fake-judge", probability: 0.7, question: "Which step comes next, towards this goal: Add a customer called Omar" },
      kind: "act",
      why: "fill in Name",
    });
  }, 1000);

  it("clicks what the judge picked, as sure as the judge was", async () => {
    expect.assertions(1);
    await expect(decideWith({ done: NOT_YET, next: choice("c2", 0.6) })).resolves.toMatchObject({
      action: { kind: "click", target: { name: "Save", nth: 0, role: "button" } },
      judgment: { answer: 'click button "Save"', probability: 0.6 },
      why: "click Save",
    });
  }, 1000);

  it("says done once the judge is sure enough the outcome is on screen, at doneAt", async () => {
    expect.assertions(2);
    const answers = { done: { probability: 0.85, value: true }, next: choice("c2", 0.9) };
    await expect(decideWith(answers)).resolves.toStrictEqual({
      evidence: "The judge sees it on screen: Omar is in the customer list",
      judgment: { answer: true, model: "fake-judge", probability: 0.85, question: "Is this on screen now: Omar is in the customer list" },
      kind: "done",
    });
    await expect(judgeDirector(fakeJudge(() => answers), { doneAt: 0.9 }).decide(ON_FORM)).resolves.toHaveProperty("kind", "act");
  }, 1000);

  it("says stuck when the judge picks nothing on offer", async () => {
    expect.assertions(2);
    await expect(decideWith({ done: NOT_YET, next: choice("c9", 0.9) })).resolves.toStrictEqual({ kind: "stuck", reason: "The judge found nothing to do next at /customers/new." });
    await expect(decideWith({ done: NOT_YET, next: choice("c1", 0.9), value: choice("email", 0.9) })).resolves.toHaveProperty("kind", "stuck");
  }, 1000);
});
