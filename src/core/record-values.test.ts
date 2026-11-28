import { customers, recordWith, scenario } from "#core/record.fixture";
import { describe, expect, it } from "vitest";
import type { Action } from "#formats/timeline";
import { actionsOf } from "#formats/events";
import { fakeSurface } from "#core/run-fixture";

const TYPING: Action = { kind: "type", target: { name: "Name", role: "textbox" }, text: "{{name}} {{password}}" },
  /**
   * A `before` that makes a customer.
   * @returns {Promise<Record<string, string>>} Its name.
   */
  makeCustomer = async (): Promise<Record<string, string>> => {
    const made = await Promise.resolve({ name: "Dan" });
    return made;
  };

describe("record: values in scripted steps", () => {
  it("types the values before() made where a scripted step names them, and never a secret's", { timeout: 5000 }, async () => {
    expect.assertions(2);
    const fake = fakeSurface({ shows: customers }),
      timeline = await recordWith({ scenario: { ...scenario, before: makeCustomer, steps: [{ do: TYPING, why: "name him" }], values: { password: "hunter2" } }, secrets: ["password"] }, fake),
      [typed] = actionsOf(timeline);
    expect(fake.performed).toStrictEqual([{ ...TYPING, text: "Dan hunter2" }]);
    expect(typed?.action).toStrictEqual({ ...TYPING, text: "Dan {{password}}" });
  });
});
