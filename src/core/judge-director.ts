/**
 * The judge director: a judge can't write, so each turn it chooses. One call answers three
 * questions about the screen: is the outcome there already, which control is next (type
 * into a field, click anything else, or scroll), and which of the scenario's values to type.
 */
import type { Action, Control, Target } from "#formats/timeline";
import type { Answer, BooleanAnswer, ChoiceAnswer, Judge, Question } from "#contracts/models";
import type { Director, Turn } from "#contracts/plugins";
import { describeAction, describeStep, describeTarget, onNeverList } from "#core/actions";

/** One thing the judge can pick: what it means to the judge, and the action it becomes. */
interface Choice {
  make: (text: string) => Action;
  meaning: string;
  typing: boolean;
  why: string;
}

/** The judge's pick as an action, with how sure it was. */
interface Pick {
  action: Action;
  probability: number;
  why: string;
}

const DONE_AT = 0.8,
  SCROLL_PIXELS = 600,
  NONE = 0,
  ONE = 1,
  UNSURE = 0,
  FIELD_ROLES = new Set(["searchbox", "spinbutton", "textbox", "textfield"]),
  /**
   * What the judge director can do with one control: type into a field, click anything else.
   * @param {Control} control - The control.
   * @param {Turn} turn - The turn: what the surface can do and what there is to type.
   * @returns {Choice[]} One choice, or none when the surface can't do it.
   */
  controlChoices = (control: Control, turn: Turn): Choice[] => {
    const target: Target = { name: control.name, nth: control.nth, role: control.role },
      field = FIELD_ROLES.has(control.role),
      // A judge can only type a value it was given, so with none there is nothing to type.
      canType = turn.actions.includes("type") && Object.keys(turn.values).length > NONE;
    if (field && canType) {
      return [{ make: (typed) => ({ kind: "type", target, text: typed }), meaning: `type into ${describeTarget(target)}`, typing: true, why: `fill in ${control.name}` }];
    }
    if (!field && turn.actions.includes("click")) {
      return [{ make: () => ({ kind: "click", target }), meaning: `click ${describeTarget(target)}`, typing: false, why: `click ${control.name}` }];
    }
    return [];
  },
  /**
   * Everything the judge can pick on this turn, never-listed controls left out.
   * @param {Turn} turn - The turn.
   * @returns {Choice[]} The choices, in the screen's reading order, then scrolling.
   */
  choicesFor = (turn: Turn): Choice[] => {
    const scroll: Choice = { make: () => ({ kind: "scroll", pixels: SCROLL_PIXELS }), meaning: "scroll down", typing: false, why: "see more" },
      controls = turn.screen.controls.filter(({ name }) => !onNeverList(name, turn.never)).flatMap((control) => controlChoices(control, turn));
    if (turn.actions.includes("scroll")) {
      return [...controls, scroll];
    }
    return controls;
  },
  /**
   * The option key for a choice.
   * @param {number} index - The choice's place in the list.
   * @returns {string} For example "c1".
   */
  keyOf = (index: number): string => `c${String(index + ONE)}`,
  /**
   * The words of the three questions, kept on the judgments so a reviewer sees what was asked.
   * @param {Turn} turn - The turn.
   * @returns {{ done: string; next: string; value: string }} The questions.
   */
  asks = (turn: Turn): { done: string; next: string; value: string } => ({
    done: `Is this on screen now: ${turn.outcome}`,
    next: `Which step comes next, towards this goal: ${turn.goal}`,
    value: "Which of these values should be typed?",
  }),
  /**
   * The questions for one turn: done always; next when there is a choice; value when a choice types.
   * @param {Turn} turn - The turn.
   * @param {Choice[]} choices - What can be done.
   * @returns {Record<string, Question>} The questions, by key.
   */
  questionsFor = (turn: Turn, choices: readonly Choice[]): Record<string, Question> => {
    const ask = asks(turn),
      next: Question = { ask: ask.next, options: Object.fromEntries(choices.map((choice, index) => [keyOf(index), choice.meaning])), type: "choice" },
      value: Question = {
        ask: ask.value,
        options: Object.fromEntries(Object.entries(turn.values).map(([name, text]) => [name, `"${text}" (${name})`])),
        type: "choice",
      };
    return {
      done: { ask: ask.done, type: "boolean" },
      ...(choices.length > NONE && { next }),
      ...(choices.some(({ typing }) => typing) && { value }),
    };
  },
  /**
   * A yes-or-no answer, or null when the judge answered something else.
   * @param {Answer<Question> | undefined} answer - The answer, if any.
   * @returns {BooleanAnswer | null} The answer.
   */
  yesOrNo = (answer?: Answer<Question>): BooleanAnswer | null => {
    if (!answer || "probabilities" in answer) {
      return null;
    }
    return answer;
  },
  /**
   * A choice answer, or null when the judge answered something else.
   * @param {Answer<Question> | undefined} answer - The answer, if any.
   * @returns {ChoiceAnswer<string> | null} The answer.
   */
  picked = (answer?: Answer<Question>): ChoiceAnswer<string> | null => {
    if (!answer || !("probabilities" in answer)) {
      return null;
    }
    return answer;
  },
  /**
   * How sure the judge was of its pick.
   * @param {ChoiceAnswer<string>} answer - A choice answer.
   * @returns {number} The probability of the option it chose.
   */
  sureOf = (answer: ChoiceAnswer<string>): number => answer.probabilities[answer.value] ?? UNSURE,
  /**
   * The judge's pick as an action. Typing is only as sure as the less sure of its two picks,
   * the field and the value.
   * @param {Turn} turn - The turn.
   * @param {Choice[]} choices - What was offered.
   * @param {Record<string, Answer<Question>>} answers - The judge's answers.
   * @returns {Pick | null} The pick, or null when it named nothing offered.
   */
  pickOf = (turn: Turn, choices: readonly Choice[], answers: Record<string, Answer<Question>>): Pick | null => {
    const next = picked(answers.next),
      choice = choices.find((_choice, index) => keyOf(index) === next?.value),
      value = picked(answers.value),
      typed = (value && turn.values[value.value]) ?? null;
    if (!next || !choice) {
      return null;
    }
    if (!choice.typing) {
      return { action: choice.make(""), probability: sureOf(next), why: choice.why };
    }
    if (!value || typed === null) {
      return null;
    }
    return { action: choice.make(typed), probability: Math.min(sureOf(next), sureOf(value)), why: choice.why };
  },
  /**
   * What the judge reads: the goal, the screen, and what was done so far.
   * @param {Turn} turn - The turn.
   * @returns {Record<string, unknown>} The state.
   */
  stateOf = (turn: Turn): Record<string, unknown> => ({
    done: turn.history.map((event) => describeStep(event)),
    goal: turn.goal,
    outcome: turn.outcome,
    screen: turn.screen.text,
    where: turn.screen.where,
  }),
  /**
   * A director that asks a judge, each turn, whether the outcome is on screen and which control is next.
   * @param {Judge} judge - The judge.
   * @param {{ doneAt?: number }} options - `doneAt`: how sure the judge must be that the outcome is on screen (default 0.8).
   * @returns {Director} The director.
   */
  judgeDirector = (judge: Judge, options: { doneAt?: number } = {}): Director => ({
    decide: async (turn) => {
      const ask = asks(turn),
        choices = choicesFor(turn),
        answers = await judge.judge(stateOf(turn), questionsFor(turn, choices)),
        done = yesOrNo(answers.done),
        pick = pickOf(turn, choices, answers),
        { model } = judge;
      if (done?.value === true && done.probability >= (options.doneAt ?? DONE_AT)) {
        return { evidence: `The judge sees it on screen: ${turn.outcome}`, judgment: { answer: true, model, probability: done.probability, question: ask.done }, kind: "done" };
      }
      if (!pick) {
        return { kind: "stuck", reason: `The judge found nothing to do next at ${turn.screen.where}.` };
      }
      return {
        action: pick.action,
        by: { kind: "judge", model },
        judgment: { answer: describeAction(pick.action), model, probability: pick.probability, question: ask.next },
        kind: "act",
        why: pick.why,
      };
    },
  });

export { judgeDirector };
