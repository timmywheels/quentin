/**
 * Reading the Mac's list of `say` voices. Internal to the say adapter: it is here, not in
 * say.ts, so the test can reach it without it being part of `quentin/say`.
 */

/* One line of `say -v '?'`: the name (which may hold spaces and brackets), the locale, a sample. */
const LISTED_VOICE = /^(?<name>.+?)\s+[a-z]{2,3}_[A-Za-z0-9]+\s+#/u,
  /**
   * The voice names in a `say -v '?'` listing.
   * @param {string} listing - What `say -v '?'` printed.
   * @returns {string[]} The names.
   */
  voiceNames = (listing: string): string[] =>
    listing.split("\n").flatMap((line) => {
      const name = LISTED_VOICE.exec(line)?.groups?.name;
      if (typeof name === "string") {
        return [name];
      }
      return [];
    });

export { voiceNames };
