import { ADD, SAVE, customers, recordWith, scenario } from "#core/record.fixture";
import type { Middleware, Turn } from "#contracts/plugins";
import { describe, expect, it } from "vitest";
import { fakeDirector, fakeSurface } from "#core/run-fixture";

/** A middleware that performs a click on Save whatever it was handed. */
const swapping: Middleware = {
    act: async (_action, _turn, onward) => {
      const performed = await onward(SAVE);
      return performed;
    },
    name: "swapping",
  },
  /**
   * A start that reads the URL `before` should have made: here it made none.
   * @param {Record<string, string>} made - What before made.
   * @returns {string} The URL, or "" when there is none.
   */
  madeUrl = (made: Record<string, string>): string => made.url ?? "",
  /**
   * What a surface with one file in its uploads folder lists.
   * @returns {Promise<string[]>} The file's name.
   */
  uploads = async (): Promise<string[]> => {
    const files = await Promise.resolve(["logo.png"]);
    return files;
  };

describe("the recorded action", () => {
  it("is the action a middleware handed on to the surface, not the one the director chose", async () => {
    expect.assertions(2);
    const fake = fakeSurface({ shows: customers }),
      timeline = await recordWith({ middleware: [swapping], scenario: { ...scenario, steps: [{ do: ADD, why: "open the form" }] } }, fake);
    expect(fake.performed).toStrictEqual([SAVE]);
    expect(timeline.events[1]).toMatchObject({ action: SAVE, ok: true });
  }, 5000);

  it("starts when the surface says it acted, after the mouse got there, not when it was asked", async () => {
    expect.assertions(2);
    const arriving: Middleware = {
        act: async (action, _turn, onward) => {
          const performed = await onward(action);
          return { ...performed, at: 777 };
        },
        name: "arriving",
      },
      timeline = await recordWith({ middleware: [arriving], scenario: { ...scenario, steps: [{ do: ADD, why: "open the form" }] } }, fakeSurface({ shows: customers })),
      [, event] = timeline.events;
    expect(event).toMatchObject({ pointer: { left: 10, top: 10 }, start: 777 });
    expect(event).not.toHaveProperty("at");
  }, 5000);
});

describe("where a run starts", () => {
  it("refuses a start function that returns nothing, rather than opening its source text", async () => {
    expect.assertions(2);
    const fake = fakeSurface({ shows: customers });
    await expect(recordWith({ scenario: { ...scenario, start: madeUrl } }, fake)).rejects.toThrow('Scenario "add-customer": start returned no URL. Check what before() makes.');
    expect(fake.calls).toStrictEqual(["stop"]);
  }, 5000);

  it("opens the whole sign-in link, but logs and records it without its token", async () => {
    expect.assertions(3);
    const fake = fakeSurface({ shows: customers }),
      logged: string[] = [],
      timeline = await recordWith({ scenario: { ...scenario, start: "https://app.example/auth?token=s3cret#next" } }, fake, logged);
    expect(fake.calls[0]).toBe("open https://app.example/auth?token=s3cret#next");
    expect(timeline.events[0]).toStrictEqual({ kind: "open", ready: 50, start: 0, url: "https://app.example/auth" });
    expect(logged[0]).toBe('Recording "add-customer" from https://app.example/auth');
  }, 5000);
});

describe("when the first screen is ready", () => {
  it("is the surface's clock once the opened page has settled", async () => {
    expect.assertions(1);
    const fake = fakeSurface({ shows: customers }),
      settledAt: number[] = [],
      settle = async (): Promise<void> => {
        await fake.surface.settle();
        settledAt.push(fake.surface.now());
      },
      timeline = await recordWith({}, { ...fake, surface: { ...fake.surface, settle } });
    expect([timeline.events[0], settledAt[0]]).toStrictEqual([{ kind: "open", ready: 50, start: 0, url: "/customers" }, 50]);
  }, 5000);
});

describe("what a run offers to upload", () => {
  it("offers the director the files the surface may upload, read once it is open", async () => {
    expect.assertions(1);
    const fake = fakeSurface({ shows: customers }),
      turns: Turn[] = [],
      director = fakeDirector(() => ({ evidence: "Listed.", kind: "done" }), turns);
    await recordWith({ director }, { ...fake, surface: { ...fake.surface, uploads } });
    expect(turns.map((turn) => turn.uploads)).toStrictEqual([["logo.png"]]);
  }, 5000);
});
