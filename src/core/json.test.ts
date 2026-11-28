import { describe, expect, it } from "vitest";
import { fieldsOf, isRecord } from "#core/json";

describe(isRecord, () => {
  it("is true only for a plain object", () => {
    expect.assertions(1);
    expect([isRecord({ name: "Omar" }), isRecord([]), isRecord(null), isRecord("Omar")]).toStrictEqual([true, false, false, false]);
  }, 1000);
});

describe(fieldsOf, () => {
  it("gives an object's fields, and none for anything else", () => {
    expect.assertions(1);
    expect([fieldsOf({ name: "Omar" }), fieldsOf(["Omar"]), fieldsOf(null)]).toStrictEqual([{ name: "Omar" }, {}, {}]);
  }, 1000);
});
