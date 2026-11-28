import { describe, expect, it } from "vitest";
import { firstShownFrom, nearestOutputTime, outputTime, sourceTime } from "#core/clock";
import { composition } from "#formats/examples/add-customer";

/*
 * The example's clips: 700-1500 at 0, 1250-2300 at 800, 2850-4200 at 1850, 4350-6100 at
 * double speed at 3200, a hold on 6100 at 4075 for 900ms, 6550-7600 at 4975, 7600-9100 at
 * 6025. The film ends at 7525.
 */
const { video } = composition,
  /**
   * A footage moment taken onto the film and back.
   * @param {number} source - A moment of the footage.
   * @returns {number | null} The footage the film shows there, or null when the moment was cut.
   */
  roundTrip = (source: number): number | null => {
    const output = outputTime(video, source);
    if (output === null) {
      return null;
    }
    return sourceTime(video, output);
  };

describe(outputTime, () => {
  it("finds a kept moment on the film, counting faster clips at their speed", { timeout: 1000 }, () => {
    expect.hasAssertions();
    expect(outputTime(video, 1000)).toBe(300);
    expect(outputTime(video, 3000)).toBe(2000);
    expect(outputTime(video, 5000)).toBe(3525);
  });

  it("puts a moment a hold splits at the end of the hold, when the footage plays on from it, and the approach before the hold", { timeout: 1000 }, () => {
    expect.hasAssertions();
    const held = [
      { at: 0, from: 0, to: 2000 },
      { at: 2000, duration: 3000, hold: 2000 },
      { at: 5000, from: 2000, to: 5000 },
    ];
    expect(outputTime(held, 1750)).toBe(1750);
    expect(outputTime(held, 2000)).toBe(5000);
    expect(outputTime(held, 5000)).toBe(8000);
  });

  it("is null for a moment the cut dropped", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(outputTime(video, 2500)).toBeNull();
  });

  it("takes the first showing of a moment two clips share, and a clip's last frame as its own", { timeout: 1000 }, () => {
    expect.assertions(2);
    expect(outputTime(video, 1400)).toBe(700);
    expect(outputTime(video, 6100)).toBe(4075);
  });
});

describe(nearestOutputTime, () => {
  it("is the moment itself when it was kept", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(nearestOutputTime(video, 1000)).toBe(300);
  });

  it("is where the film picks up again when the moment was cut", { timeout: 1000 }, () => {
    expect.assertions(2);
    expect(nearestOutputTime(video, 2500)).toBe(1850);
    expect(nearestOutputTime(video, 6300)).toBe(4975);
  });

  it("is the end of the film for a moment after all of it, and its start with no clips", { timeout: 1000 }, () => {
    expect.assertions(2);
    expect(nearestOutputTime(video, 9500)).toBe(7525);
    expect(nearestOutputTime([], 500)).toBe(0);
  });
});

describe(firstShownFrom, () => {
  it("is the moment itself when it was kept, and where the footage picks up when it was cut", { timeout: 1000 }, () => {
    expect.assertions(2);
    expect(firstShownFrom(video, 1000)).toBe(300);
    expect(firstShownFrom(video, 2500)).toBe(1850);
  });

  it("is the start of a hold that shows a later frame, before the footage plays on from it", { timeout: 1000 }, () => {
    expect.assertions(2);
    const held = [
      { at: 0, from: 0, to: 1000 },
      { at: 1000, duration: 2000, hold: 3000 },
      { at: 3000, from: 3000, to: 4000 },
    ];
    expect(firstShownFrom(held, 2000)).toBe(1000);
    expect(nearestOutputTime(held, 2000)).toBe(3000);
  });

  it("is the end of the film for a moment after all of it", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(firstShownFrom(video, 20_000)).toBe(7525);
  });
});

describe(sourceTime, () => {
  it("is the footage playing at a film moment, at the clip's speed", { timeout: 1000 }, () => {
    expect.hasAssertions();
    expect(sourceTime(video, 300)).toBe(1000);
    expect(sourceTime(video, 800)).toBe(1250);
    expect(sourceTime(video, 3525)).toBe(5000);
  });

  it("is the held frame during a hold", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(sourceTime(video, 4500)).toBe(6100);
  });

  it("is null at the end of the film and after it", { timeout: 1000 }, () => {
    expect.assertions(2);
    expect(sourceTime(video, 7525)).toBeNull();
    expect(sourceTime(video, 8000)).toBeNull();
  });

  it("goes back to the moment outputTime came from", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect([1000, 3000, 5000, 7000, 9000].map((source) => roundTrip(source))).toStrictEqual([1000, 3000, 5000, 7000, 9000]);
  });
});
