/**
 * Turning the one probability Claude gives for a choice into one per option. Internal to the
 * Anthropic adapter: it is here, not in anthropic.ts, so the test can reach it without it
 * being part of `quentin/anthropic`.
 */

const CERTAIN = 1,
  /**
   * A choice's probabilities: the chosen option gets the stated probability, and the rest
   * share what remains evenly, since one call gives only the one number.
   * @param {string[]} options - Every option key.
   * @param {string} chosen - The option picked.
   * @param {number} probability - How likely the pick is right.
   * @returns {Record<string, number>} A probability per option.
   */
  spread = (options: string[], chosen: string, probability: number): Record<string, number> => {
    const share = (CERTAIN - probability) / Math.max(options.length - CERTAIN, CERTAIN),
      chance = (option: string): number => {
        if (option === chosen) {
          return probability;
        }
        return share;
      };
    return Object.fromEntries(options.map((option) => [option, chance(option)]));
  };

export { spread };
