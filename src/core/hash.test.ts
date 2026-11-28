import { describe, expect, it } from "vitest";
import { hashBytes, hashJson, stableJson } from "#core/hash";

describe(hashBytes, () => {
  it("gives the SHA-256 of text as lowercase hex", () => {
    expect.assertions(1);
    // The published test vector for "abc".
    expect(hashBytes("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  }, 1000);

  it("gives bytes and the same text the same hash", () => {
    expect.assertions(1);
    expect(hashBytes(new TextEncoder().encode("abc"))).toBe(hashBytes("abc"));
  }, 1000);
});

describe(stableJson, () => {
  it("sorts keys at every depth", () => {
    expect.assertions(1);
    // Parsed from text, since an object literal here must be written sorted.
    const unsorted: unknown = JSON.parse('{"zebra":{"beta":2,"alpha":1},"apple":[{"dog":1,"cat":2}]}');
    expect(stableJson(unsorted)).toBe('{"apple":[{"cat":2,"dog":1}],"zebra":{"alpha":1,"beta":2}}');
  }, 1000);

  it("sorts keys by code unit, whatever the machine's locale", () => {
    expect.assertions(1);
    // A locale sort puts "_" first and "B" beside "b"; code units put capitals before "_" and lower case.
    const unsorted: unknown = JSON.parse('{"é":6,"b":4,"_":2,"e":5,"B":1,"a":3}');
    expect(stableJson(unsorted)).toBe('{"B":1,"_":2,"a":3,"b":4,"e":5,"é":6}');
  }, 1000);

  it("keeps the order of arrays, which is meaning, not layout", () => {
    expect.assertions(1);
    expect(stableJson([3, 1, 2])).toBe("[3,1,2]");
  }, 1000);
});

describe(hashJson, () => {
  it("ignores key order", () => {
    expect.assertions(1);
    const topFirst = Object.fromEntries([
      ["top", 2],
      ["left", 1],
    ]);
    expect(hashJson(topFirst)).toBe(hashJson({ left: 1, top: 2 }));
  }, 1000);

  it("tells different values apart", () => {
    expect.assertions(2);
    expect(hashJson({ left: 1 })).not.toBe(hashJson({ left: 2 }));
    expect(hashJson([1, 2])).not.toBe(hashJson([2, 1]));
  }, 1000);
});
