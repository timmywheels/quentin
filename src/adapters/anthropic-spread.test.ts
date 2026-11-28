import { describe, expect, it } from "vitest";
import { spread } from "#adapters/anthropic-spread";

describe(spread, () => {
  it("gives the chosen option its probability and shares the rest evenly", () => {
    expect.assertions(2);
    expect(spread(["yes", "no", "maybe"], "no", 0.5)).toStrictEqual({ maybe: 0.25, no: 0.5, yes: 0.25 });
    expect(spread(["only"], "only", 0)).toStrictEqual({ only: 0 });
  }, 1000);
});
