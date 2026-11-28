import { describe, expect, it } from "vitest";
import { eased, seconds, term, within } from "#renderers/ease";

describe(eased, () => {
  it("holds the first value before the first key and the last after the last, easing between", () => {
    expect.assertions(1);
    expect(
      eased(
        [
          { at: 1000, value: 100 },
          { at: 1500, value: 300 },
        ],
        "t",
      ),
    ).toBe("lt(t,1)*100+gte(t,1)*lt(t,1.5)*(100+200*((t-1)/0.5)*((t-1)/0.5)*(3-2*((t-1)/0.5)))+gte(t,1.5)*300");
  }, 1000);

  it("writes a resting stretch as its value and skips keys at the same moment, which would divide by zero", () => {
    expect.assertions(1);
    expect(
      eased(
        [
          { at: 0, value: 10 },
          { at: 500, value: 10 },
          { at: 500, value: -20 },
          { at: 1000, value: -20 },
        ],
        "(on/30)",
      ),
    ).toBe("lt((on/30),0)*10+gte((on/30),0)*lt((on/30),0.5)*10+gte((on/30),0.5)*lt((on/30),1)*(-20)+gte((on/30),1)*(-20)");
  }, 1000);

  it("is the bare value when nothing moves", () => {
    expect.assertions(2);
    expect(eased([{ at: 0, value: 42 }], "t")).toBe("42");
    expect(
      eased(
        [
          { at: 0, value: 7 },
          { at: 900, value: 7 },
        ],
        "t",
      ),
    ).toBe("7");
  }, 1000);

  it("refuses no keys at all", () => {
    expect.assertions(1);
    expect(() => eased([], "t")).toThrow("A moving value needs at least one key.");
  }, 1000);
});

describe("eased with keys close together", () => {
  it("jumps between keys under half a millisecond apart, which round to one moment and would divide by zero", () => {
    expect.assertions(1);
    expect(
      eased(
        [
          { at: 1000, value: 10 },
          { at: 1000.4, value: 20 },
          { at: 2000, value: 30 },
        ],
        "t",
      ),
    ).toBe("lt(t,1)*10+gte(t,1)*lt(t,2)*(20+10*((t-1)/1)*((t-1)/1)*(3-2*((t-1)/1)))+gte(t,2)*30");
  }, 1000);

  it("divides by the stretch as its ends are written, so it eases from 0 to 1 between them", () => {
    expect.assertions(1);
    // 1000.4 and 1000.8 are written 1 and 1.001: the stretch is 0.001s, not 0.0004 rounded to 0.
    expect(
      eased(
        [
          { at: 1000.4, value: 0 },
          { at: 1000.8, value: 100 },
        ],
        "t",
      ),
    ).toBe("lt(t,1)*0+gte(t,1)*lt(t,1.001)*(0+100*((t-1)/0.001)*((t-1)/0.001)*(3-2*((t-1)/0.001)))+gte(t,1.001)*100");
  }, 1000);
});

describe(within, () => {
  it("is 1 inside any of the stretches, ends excluded so stretches that meet never both count", () => {
    expect.assertions(2);
    expect(
      within(
        [
          { at: 1000, duration: 500 },
          { at: 1500, duration: 250 },
        ],
        "t",
      ),
    ).toBe("gte(t,1)*lt(t,1.5)+gte(t,1.5)*lt(t,1.75)");
    expect(within([], "t")).toBe("0");
  }, 1000);
});

describe("seconds and term", () => {
  it("round to the millisecond and bracket negatives", () => {
    expect.assertions(3);
    expect(seconds(1234.5678)).toBe("1.235");
    expect(term(-3)).toBe("(-3)");
    expect(term(2.5)).toBe("2.5");
  }, 1000);
});
