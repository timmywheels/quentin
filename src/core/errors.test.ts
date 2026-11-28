import { describe, expect, it } from "vitest";
import { firstLine, messageOf } from "#core/errors";

describe(messageOf, () => {
  it("gives an error's message, or anything else thrown as text", () => {
    expect.assertions(1);
    expect([messageOf(new Error("Covered\n  at click")), messageOf("plain"), messageOf(404)]).toStrictEqual(["Covered\n  at click", "plain", "404"]);
  }, 1000);
});

describe(firstLine, () => {
  it("keeps the first line of an error, or of anything else thrown", () => {
    expect.assertions(1);
    expect([firstLine(new Error("Covered\n  at click")), firstLine("plain"), firstLine(404)]).toStrictEqual(["Covered", "plain", "404"]);
  }, 1000);
});
