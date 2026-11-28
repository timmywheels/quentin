/**
 * Jev (TypeSafe's System One model, through the Vercel AI Gateway) as a Judge. It answers
 * only yes/no and multiple choice, with a probability for every answer, which is exactly a
 * Judge: every question about one state goes in one request.
 */
import type { Answers, BooleanAnswer, ChoiceAnswer, ChoiceQuestion, Judge, Question, Questions } from "#contracts/models";
import { fieldsOf, isRecord } from "#core/json";
import { sendJson } from "#adapters/http";

interface JevOptions {
  /** A Vercel AI Gateway key. */
  apiKey: string;
  /** Default "typesafe-ai/jev". */
  model?: string;
}

const ENDPOINT = "https://ai-gateway.vercel.sh/v4/ai/evaluation-model",
  DEFAULT_MODEL = "typesafe-ai/jev",
  EVEN = 0.5,
  CERTAIN = 1,
  NONE = 0,
  /**
   * A question as Jev's protocol asks it: instructions, and criteria for a choice's options.
   * @param {Question} question - A boolean or choice question.
   * @returns {Record<string, unknown>} The question in Jev's shape.
   */
  toJev = (question: Question): Record<string, unknown> => {
    if (question.type === "boolean") {
      return { instructions: question.ask, type: "boolean" };
    }
    return { criteria: question.options, instructions: question.ask, type: "choice" };
  },
  /**
   * A probability Jev gave, checked: a number from 0 to 1. Anything else is refused, so an
   * unreadable answer can never pass as a confident one (NaN fails every "too unsure" test).
   * @param {string} key - The question's key.
   * @param {unknown} probability - What Jev gave.
   * @returns {number} The probability.
   */
  probabilityOf = (key: string, probability: unknown): number => {
    if (typeof probability !== "number" || !(probability >= NONE && probability <= CERTAIN)) {
      throw new Error(`Jev's answer to "${key}" has no probability between 0 and 1.`);
    }
    return probability;
  },
  /**
   * What Jev gave for one option: 0 when it left the option out, and anything it did give
   * (null included) as it is, to be checked.
   * @param {Record<string, unknown>} probabilities - Jev's probabilities, by option.
   * @param {string} option - The option.
   * @returns {unknown} The value.
   */
  givenFor = (probabilities: Record<string, unknown>, option: string): unknown => {
    if (!Object.hasOwn(probabilities, option)) {
      return NONE;
    }
    return probabilities[option];
  },
  /**
   * A yes/no answer: Jev gives the probability of yes; Quentin keeps the answer and how
   * likely that answer is right.
   * @param {string} key - The question's key.
   * @param {unknown} given - Jev's probability of yes.
   * @returns {BooleanAnswer} The answer.
   */
  readBoolean = (key: string, given: unknown): BooleanAnswer => {
    const probability = probabilityOf(key, given);
    if (probability >= EVEN) {
      return { probability, value: true };
    }
    return { probability: CERTAIN - probability, value: false };
  },
  /**
   * A choice: the option Jev picked, with its probability for each option asked about (0 for
   * one it left out).
   * @param {string} key - The question's key.
   * @param {ChoiceQuestion} question - What was asked.
   * @param {Record<string, unknown>} given - Jev's answer.
   * @returns {ChoiceAnswer<string>} The answer.
   */
  readChoice = (key: string, question: ChoiceQuestion, given: Record<string, unknown>): ChoiceAnswer<string> => {
    const { choice, probabilities } = given,
      options = Object.keys(question.options);
    if (typeof choice !== "string" || !options.includes(choice)) {
      throw new Error(`Jev's answer to "${key}" isn't one it was asked for: ${JSON.stringify(choice ?? null)}.`);
    }
    if (!isRecord(probabilities)) {
      throw new Error(`Jev's answer to "${key}" came without probabilities.`);
    }
    return {
      probabilities: Object.fromEntries(options.map((option) => [option, probabilityOf(`${key}: ${option}`, givenFor(probabilities, option))])),
      value: choice,
    };
  },
  /**
   * Checks one of Jev's answers against its question.
   * @param {string} key - The question's key.
   * @param {Question} question - What was asked.
   * @param {unknown} given - Jev's answer for that key.
   * @returns {BooleanAnswer | ChoiceAnswer<string>} The answer.
   */
  readAnswer = (key: string, question: Question, given: unknown): BooleanAnswer | ChoiceAnswer<string> => {
    if (!isRecord(given)) {
      throw new Error(`Jev didn't answer "${key}".`);
    }
    if (question.type === "boolean") {
      return readBoolean(key, given.probability);
    }
    return readChoice(key, question, given);
  },
  /**
   * Maps Jev's answers into Quentin's.
   * @param {Questions} questions - What was asked.
   * @param {unknown} body - Jev's response body.
   * @returns {Answers<Asked>} An answer per question.
   */
  toAnswers = <Asked extends Questions>(questions: Asked, body: unknown): Answers<Asked> => {
    const answers = fieldsOf(fieldsOf(body).answers);
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Each entry is built from its own question's type, which TypeScript can't follow through a map.
    return Object.fromEntries(Object.entries(questions).map(([key, question]) => [key, readAnswer(key, question, answers[key])])) as Answers<Asked>;
  },
  /**
   * Jev as a Judge.
   * @param {JevOptions} options - The gateway key, and the model when not Jev itself.
   * @returns {Judge} The adapter.
   */
  jev = (options: JevOptions): Judge => {
    const model = options.model ?? DEFAULT_MODEL;
    return {
      judge: async (state, questions) => {
        const asked = Object.fromEntries(Object.entries(questions).map(([key, question]) => [key, toJev(question)])),
          body = await sendJson({
            init: {
              body: JSON.stringify({ questions: asked, state }),
              headers: {
                "ai-evaluation-model-specification-version": "4",
                "ai-gateway-auth-method": "api-key",
                "ai-gateway-protocol-version": "0.0.1",
                "ai-model-id": model,
                authorization: `Bearer ${options.apiKey}`,
                "content-type": "application/json",
              },
              method: "POST",
            },
            url: ENDPOINT,
            vendor: "Jev",
          });
        return toAnswers(questions, body);
      },
      model,
    };
  };

export { jev };
export type { JevOptions };
