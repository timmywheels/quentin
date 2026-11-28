/**
 * Content hashes: what makes an asset's identity and a pass's cache key. JSON is hashed in
 * a stable form (keys sorted at every depth), so the same value always gives the same key
 * however its object was built.
 */
import { createHash } from "node:crypto";

/**
 * Rebuilds a value with every object's keys in UTF-16 code unit order. Not localeCompare:
 * its order follows the machine's locale and ICU version, so two machines would key and
 * write the same build differently.
 * @param {unknown} value - Anything JSON can hold.
 * @returns {unknown} The same value, keys sorted.
 */
const sorted = (value: unknown): unknown => {
    if (Array.isArray(value)) {
      return value.map((entry: unknown) => sorted(entry));
    }
    if (typeof value === "object" && value !== null) {
      return Object.fromEntries(
        Object.entries(value)
          .toSorted(([left], [right]) => Number(left > right) - Number(left < right))
          .map(([key, entry]) => [key, sorted(entry)]),
      );
    }
    return value;
  },
  /**
   * The SHA-256 of some bytes or text, as lowercase hex.
   * @param {Uint8Array | string} content - What to hash.
   * @returns {string} The hash.
   */
  hashBytes = (content: Uint8Array | string): string => createHash("sha256").update(content).digest("hex"),
  /**
   * JSON in a stable form: the same value always gives the same text.
   * @param {unknown} value - Anything JSON can hold.
   * @returns {string} The text.
   */
  stableJson = (value: unknown): string => JSON.stringify(sorted(value)),
  /**
   * The hash of a value's stable JSON: a cache key that ignores key order.
   * @param {unknown} value - Anything JSON can hold.
   * @returns {string} The hash.
   */
  hashJson = (value: unknown): string => hashBytes(stableJson(value));

export { hashBytes, hashJson, stableJson };
