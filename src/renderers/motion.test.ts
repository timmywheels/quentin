import { camera, pointer } from "#renderers/motion";
import { describe, expect, it } from "vitest";
import type { Composition } from "#formats/composition";
import { composition as example } from "#formats/examples/add-customer";

const click: Composition = {
    ...example,
    cursor: [
      { at: 0, left: 100, top: 100 },
      { at: 1000, left: 500, top: 300 },
      { at: 1200, down: true, left: 500, top: 300 },
      { at: 1350, left: 500, top: 300 },
    ],
  },
  /**
   * One option's value from a filter statement.
   * @param {string} statement - The statement.
   * @param {string} name - The option.
   * @returns {string} Its value, without quotes.
   */
  option = (statement: string, name: string): string => new RegExp(`[:=]${name}='(?<value>[^']*)'`, "u").exec(statement)?.groups?.value ?? "",
  zoom = { height: 540, left: 480, top: 270, width: 960 };

describe(pointer, () => {
  it("glides the resting cursor between keys with its tip on each point, shown while not pressed", { timeout: 1000 }, () => {
    expect.hasAssertions();
    // At 1080p the resting sprite's tip is 6 pixels in from its corner.
    const statement = pointer(click, { input: 1, pressed: false })("v9", "v10");
    // Format yuv444: overlay's default yuv420 moves the cursor in steps of two pixels.
    expect(statement).toMatch(/^\[1:v\]format=rgba\[v10c\];\[v9\]\[v10c\]overlay=x='.*':eval=frame:format=yuv444:enable='.*'\[v10\]$/u);
    expect(option(statement, "x")).toBe("lt(t,0)*94+gte(t,0)*lt(t,1)*(94+400*((t-0)/1)*((t-0)/1)*(3-2*((t-0)/1)))+gte(t,1)*lt(t,1.2)*494+gte(t,1.2)*lt(t,1.35)*494+gte(t,1.35)*494");
    expect(option(statement, "enable")).toBe("1-(gte(t,1.2)*lt(t,1.35))");
  });

  it("shows the smaller pressed cursor from each down key to the next key, its tip on the same point", { timeout: 1000 }, () => {
    expect.assertions(2);
    const statement = pointer(click, { input: 2, pressed: true })("v10", "v11");
    expect(option(statement, "enable")).toBe("gte(t,1.2)*lt(t,1.35)");
    expect(option(statement, "y")).toBe("lt(t,0)*96+gte(t,0)*lt(t,1)*(96+200*((t-0)/1)*((t-0)/1)*(3-2*((t-0)/1)))+gte(t,1)*lt(t,1.2)*296+gte(t,1.2)*lt(t,1.35)*296+gte(t,1.35)*296");
  });

  it("keeps the cursor pressed to the end of the film when no key lifts it", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(option(pointer({ ...example, cursor: [{ at: 7000, down: true, left: 1, top: 1 }] }, { input: 2, pressed: true })("a", "b"), "enable")).toBe("gte(t,7)*lt(t,7.525)");
  });
});

describe(camera, () => {
  it("cuts the footage's frame out of the canvas-sized footage layer, and only that with no camera", { timeout: 1000 }, () => {
    expect.assertions(1);
    // The example's footage sits at left 96, 1728 by 1080.
    expect(camera(example, [])("v12", "v13")).toBe("[v12]crop=1728:1080:96:0[v13]");
  });

  it("eases from the whole frame into the rect, in the frame's own pixels, and back out, each over 900ms, timed by frame", { timeout: 1000 }, () => {
    expect.hasAssertions();
    const statement = camera(example, [{ at: 1000, duration: 3000, kind: "camera", rect: zoom }])("v12", "v13");
    expect(statement).toMatch(/^\[v12\]crop=1728:1080:96:0,perspective=x0='.*':eval=frame\[v13\]$/u);
    // The rect's left, 480 on the canvas, is 384 into the frame.
    expect(option(statement, "x0")).toBe(
      "lt((on/30),1)*0+gte((on/30),1)*lt((on/30),1.9)*(0+384*(((on/30)-1)/0.9)*(((on/30)-1)/0.9)*(3-2*(((on/30)-1)/0.9)))+gte((on/30),1.9)*lt((on/30),3.1)*384+gte((on/30),3.1)*lt((on/30),4)*(384+(-384)*(((on/30)-3.1)/0.9)*(((on/30)-3.1)/0.9)*(3-2*(((on/30)-3.1)/0.9)))+gte((on/30),4)*0",
    );
    // The bottom right corner tracks the rect's far edges: 1728 to 1344 across, 1080 to 810 down.
    expect([option(statement, "x3").includes("gte((on/30),1.9)*lt((on/30),3.1)*1344"), option(statement, "y3").includes("gte((on/30),1.9)*lt((on/30),3.1)*810")]).toStrictEqual([true, true]);
  });

  it("moves straight from one camera's rect to the next when they meet, and splits a short camera's time in half", { timeout: 1000 }, () => {
    expect.assertions(1);
    const statement = camera(example, [
      { at: 2000, duration: 1000, kind: "camera", rect: { ...zoom, left: 96 } },
      { at: 0, duration: 2000, kind: "camera", rect: zoom },
    ])("v12", "v13");
    expect(option(statement, "x0")).toBe(
      "lt((on/30),0)*0+gte((on/30),0)*lt((on/30),0.9)*(0+384*(((on/30)-0)/0.9)*(((on/30)-0)/0.9)*(3-2*(((on/30)-0)/0.9)))+gte((on/30),0.9)*lt((on/30),1.1)*384+gte((on/30),1.1)*lt((on/30),2.5)*(384+(-384)*(((on/30)-1.1)/1.4)*(((on/30)-1.1)/1.4)*(3-2*(((on/30)-1.1)/1.4)))+gte((on/30),2.5)*lt((on/30),3)*0+gte((on/30),3)*0",
    );
  });

  it("slides a rect that runs out of the frame back into it, keeping its shape", { timeout: 1000 }, () => {
    expect.assertions(2);
    const statement = camera(example, [{ at: 0, duration: 2000, kind: "camera", rect: { height: 540, left: 1500, top: -100, width: 960 } }])("v12", "v13");
    // The frame is 1728 wide, so a 960-wide rect starts at most 768 in; its top comes down to 0.
    expect(option(statement, "x0")).toContain("gte((on/30),0.9)*lt((on/30),1.1)*768");
    expect(option(statement, "y2")).toContain("gte((on/30),0.9)*lt((on/30),1.1)*540");
  });
});
