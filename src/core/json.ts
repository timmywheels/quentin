/**
 * Reading untyped JSON (a config file, a vendor's reply) one field at a time, without
 * trusting its shape.
 */

/**
 * Whether a value is a plain JSON object.
 * @param {unknown} value - Anything parsed from JSON.
 * @returns {boolean} True for an object that isn't an array or null.
 */
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value),
  /**
   * A JSON object's fields, or none when the value isn't an object.
   * @param {unknown} value - Anything parsed from JSON.
   * @returns {Record<string, unknown>} The fields.
   */
  fieldsOf = (value: unknown): Record<string, unknown> => {
    if (isRecord(value)) {
      return value;
    }
    return {};
  };

export { fieldsOf, isRecord };
