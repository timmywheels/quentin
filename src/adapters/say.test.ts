import { describe, expect, it } from "vitest";
import { say } from "#adapters/say";
import { tempStore } from "#core/temp.fixture";


describe(say, () => {
  it("is identified by its voice, so another voice is another recording", () => {
    expect.assertions(2);
    expect(say().id).toBe("say:default");
    expect(say({ voice: "Samantha" }).id).toBe("say:Samantha");
  }, 1000);

  it("refuses an empty line before saying anything", async () => {
    expect.assertions(1);
    await expect(say().speak(["Open the list.", ""], await tempStore())).rejects.toThrow("Line 2 is empty: there is nothing to say.");
  }, 5000);

  it("says nothing for no lines", async () => {
    expect.assertions(1);
    await expect(say().speak([], await tempStore())).resolves.toStrictEqual([]);
  }, 5000);
});
