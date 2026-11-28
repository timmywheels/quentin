/**
 * What a thrown value says. Anything can be thrown, so these read an Error's message and fall
 * back to the value itself, never showing the "Error: " in front.
 */

/**
 * What an error says.
 * @param {unknown} error - Anything thrown.
 * @returns {string} Its message, or the value as text when it isn't an Error or has none.
 */
const messageOf = (error: unknown): string => (error instanceof Error && error.message) || String(error),
  /**
   * The first line of what an error says: what a timeline records and a log shows.
   * @param {unknown} error - Anything thrown.
   * @returns {string} One line.
   */
  firstLine = (error: unknown): string => {
    const message = messageOf(error),
      [line = message] = message.split("\n");
    return line;
  };

export { firstLine, messageOf };
