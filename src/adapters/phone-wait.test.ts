import { describe, expect, it } from "vitest";
import { untilShown, untilStill, waitFor } from "#adapters/phone-wait";
import { setImmediate as nextTurn } from "node:timers/promises";

/* A screen that reads as each of these in turn, then as the last one for good. */
const screens = (...seen: string[]): { look: () => Promise<string>; reads: () => number } => {
    let count = 0;
    return {
      look: async () => {
        count += 1;
        await nextTurn();
        return seen[Math.min(count, seen.length) - 1] ?? "";
      },
      reads: () => count,
    };
  },
  /* Finds a control on a screen once it says something, as a phone's tree lookup throws until then. */
  findOn =
    (screen: ReturnType<typeof screens>): (() => Promise<string>) =>
    async () => {
      const seen = await screen.look();
      if (seen === "") {
        throw new Error('No button named "Review" on the phone\'s screen.');
      }
      return seen;
    },
  /* A control that never shows up. */
  missing = async (): Promise<string> => {
    await nextTurn();
    throw new Error('No button named "Done" on the phone\'s screen.');
  };

describe(untilStill, () => {
  it("returns once two reads in a row agree", { timeout: 5000 }, async () => {
    expect.assertions(1);
    const screen = screens("sliding", "sliding in", "there", "there");
    await untilStill(screen.look, 5000);
    expect(screen.reads()).toBe(4);
  });

  it("keeps reading a screen that never stops changing until the limit, then gives up", { timeout: 5000 }, async () => {
    expect.assertions(2);
    let tick = 0;
    const started = performance.now();
    await untilStill(async () => {
      tick += 1;
      await nextTurn();
      return String(tick);
    }, 600);
    // It stops only once the clock has passed the limit, so the lower bound is exact.
    expect(performance.now() - started).toBeGreaterThanOrEqual(600);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe(untilShown, () => {
  it("returns once the screen says something", { timeout: 5000 }, async () => {
    expect.assertions(1);
    const screen = screens("", "", "- button \"General\"");
    await untilShown(screen.look, 5000);
    expect(screen.reads()).toBe(3);
  });

  it("keeps reading a screen that stays empty until the limit, then gives up", { timeout: 5000 }, async () => {
    expect.assertions(2);
    const screen = screens(""),
      started = performance.now();
    await untilShown(screen.look, 300);
    expect(performance.now() - started).toBeGreaterThanOrEqual(300);
    // A read every 250ms: the first, one at 250ms, and the one past the limit.
    expect(screen.reads()).toBeGreaterThanOrEqual(3);
  });
});

describe(waitFor, () => {
  it("ends once the control is found, and fails with what finding it said when it never shows up", { timeout: 5000 }, async () => {
    expect.hasAssertions();
    const screen = screens("", "", "found");
    await waitFor({ kind: "wait", ms: 5000, until: { name: "Review", role: "button" } }, findOn(screen));
    expect(screen.reads()).toBe(4);
    await expect(waitFor({ kind: "wait", ms: 300, until: { name: "Done", role: "button" } }, missing)).rejects.toThrow('No button named "Done"');
    await expect(waitFor({ kind: "wait", ms: 10 }, missing)).resolves.toBeUndefined();
  });
});
