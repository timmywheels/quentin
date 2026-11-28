/**
 * The redact pass's talk with the judge: one question per control on each screen, asking
 * whether it shows personal data.
 */
import type { BooleanQuestion, Judge } from "#contracts/models";
import type { RedactOptions, Showing } from "#passes/redact";
import type { Control } from "#formats/timeline";
import type { PassContext } from "#contracts/plugins";

const NONE = 0,
  PERSONAL = 0.5,
  /**
   * Asks the judge, one call per screen, which controls show personal data.
   * @param {Judge} judge - The judge.
   * @param {Showing[]} shown - The showings.
   * @returns {Promise<Control[]>} The controls it says do.
   */
  judged = async (judge: Judge, shown: readonly Showing[]): Promise<Control[]> => {
    const asked = await Promise.all(
      shown.map(async ({ screen }) => {
        const questions = Object.fromEntries(
            screen.controls.map((control, index): [string, BooleanQuestion] => [
              `control${String(index)}`,
              { ask: `Does the ${control.role} "${control.name}" show a person's name, phone number, email, address or other personal data?`, type: "boolean" },
            ]),
          ),
          answers = await judge.judge({ screen: screen.text, where: screen.where }, questions);
        return screen.controls.filter((_control, index) => {
          const answer = answers[`control${String(index)}`];
          return answer?.value === true && answer.probability > PERSONAL;
        });
      }),
    );
    return asked.flat();
  },
  /**
   * The judge to ask, when the pass was asked to use one and the context has one.
   * @param {RedactOptions} options - The pass's options.
   * @param {PassContext} context - The build's context.
   * @returns {Judge | null} The judge, or null when only the patterns decide.
   */
  judgeFor = (options: RedactOptions, context: PassContext): Judge | null => {
    if (options.judge !== true) {
      return null;
    }
    if (!context.judge) {
      context.log("redact: no judge in the context, so only the patterns decide what is blurred.");
      return null;
    }
    return context.judge;
  },
  /**
   * The controls the judge flags, asking only about screens that have controls.
   * @param {RedactOptions} options - The pass's options.
   * @param {PassContext} context - The build's context.
   * @param {Showing[]} shown - The showings.
   * @returns {Promise<Set<Control>>} The flagged controls; none without a judge.
   */
  flaggedFor = async (options: RedactOptions, context: PassContext, shown: readonly Showing[]): Promise<Set<Control>> => {
    const judge = judgeFor(options, context),
      asking = shown.filter(
        (showing, index) => showing.screen.controls.length > NONE && shown.findIndex((other) => other.id === showing.id) === index,
      );
    if (!judge) {
      return new Set();
    }
    return new Set(await judged(judge, asking));
  };

export { flaggedFor };
