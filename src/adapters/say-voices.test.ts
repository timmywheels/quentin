import { describe, expect, it } from "vitest";
import { voiceNames } from "#adapters/say-voices";

describe(voiceNames, () => {
  it("reads the names from say's list of voices, spaces and brackets included", () => {
    expect.assertions(1);
    const listing = [
      "Albert              en_US    # Hello! My name is Albert.",
      "Bad News            en_US    # Hello! My name is Bad News.",
      "Eddy (English (UK)) en_GB    # Hello! My name is Eddy.",
      "Meijia              zh_TW    # 你好，我叫美佳。",
      "",
    ].join("\n");
    expect(voiceNames(listing)).toStrictEqual(["Albert", "Bad News", "Eddy (English (UK))", "Meijia"]);
  }, 1000);
});
