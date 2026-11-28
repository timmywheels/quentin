/**
 * How the example's scenarios reach the example app. A run serves the app itself, unless
 * QUENTIN_EXAMPLE_URL already points at one (the media test serves it and sets that).
 */
import type { Made, Scenario } from "quentin";

/** The app while it is served: its address, and how to stop it. */
interface Served {
  close: () => Promise<void>;
  url: string;
}

/** What every example scenario shares: bringing the app up, where to start, and taking it down. */
type ExampleApp = Required<Pick<Scenario, "after" | "before">> & { start: (made: Made) => string };

const URL_VARIABLE = "QUENTIN_EXAMPLE_URL",
  /* Each run starts from the app's seed customers, whatever the last run added. */
  RESET = "?reset=1",
  /**
   * The app's address, when something else already serves it.
   * @returns {string | null} QUENTIN_EXAMPLE_URL, or null when it isn't set.
   */
  given = (): string | null => {
    // oxlint-disable-next-line node/no-process-env -- The one setting the example reads, so a test can point it at an app it serves.
    const url = process.env[URL_VARIABLE] ?? "";
    if (url === "") {
      return null;
    }
    return url;
  },
  /**
   * The example app's part of a scenario.
   * @param {() => Promise<Served>} serve - Serves the app on a free port (serveExample from example/serve.ts).
   * @returns {ExampleApp} The scenario's before, start and after.
   */
  exampleApp = (serve: () => Promise<Served>): ExampleApp => {
    const running: { served: Served | null } = { served: null };
    return {
      after: async () => {
        await running.served?.close();
        running.served = null;
      },
      before: async () => {
        if (given() === null) {
          running.served = await serve();
        }
        return {};
      },
      start: () => {
        const base = running.served?.url ?? given();
        if (base === null) {
          throw new Error(`The example app isn't being served: set ${URL_VARIABLE} to its address.`);
        }
        return new URL(RESET, base).href;
      },
    };
  };

export { exampleApp };
export type { ExampleApp };
