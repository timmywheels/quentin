import { clickCommands, locate, pressYaml, scrollYaml, typeCommands, typed } from "#adapters/phone-gestures";
import { describe, expect, it } from "vitest";
import { flow, typeYaml } from "#adapters/phone-flow";
import { pickDevice, pngSize } from "#adapters/phone-simctl";
import { encodePng } from "#core/png";
import { parseLine } from "#adapters/phone-rpc";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { readScreen } from "#adapters/phone-screen";

/*
 * Real hierarchies from Maestro's iOS driver (iPhone 17 Pro simulator, iOS 26.5, at 3 pixels
 * per point): Settings' first screen, General › Keyboard with its switches, and Settings with
 * "Wi" typed into its search field and the keyboard up.
 */
const SCALE = 3,
  PHONE = { height: 874, width: 402 },
  fixture = async (name: string): Promise<unknown> => {
    const text = await readFile(path.join(import.meta.dirname, "fixtures", `phone-${name}.json`), "utf8"),
      body: unknown = JSON.parse(text);
    return body;
  },
  /* A hand-made app with two buttons sharing a name and one reported twice in the same place. */
  node = (kind: number, label: string, frame: [number, number, number, number]): Record<string, unknown> => ({
    children: [],
    elementType: kind,
    enabled: true,
    frame: { "Height": frame[3], "Width": frame[2], "X": frame[0], "Y": frame[1] },
    identifier: "",
    label,
    title: "",
  }),
  REPEATS = {
    axElement: {
      ...node(0, "", [0, 0, 0, 0]),
      children: [
        {
          ...node(2, "Notes", [0, 0, 400, 800]),
          children: [node(9, "Delete", [0, 100, 100, 40]), node(9, "Delete", [0, 100, 100, 40]), node(9, "Delete", [0, 300, 100, 40])],
        },
      ],
    },
  };

describe(readScreen, () => {
  it("reads Settings: its rows as buttons and its search field, at the footage's pixel size", async () => {
    expect.assertions(4);
    const screen = readScreen(await fixture("settings"), SCALE);
    expect(screen.where).toBe("Settings");
    expect(screen.points).toStrictEqual(PHONE);
    expect(screen.text.split("\n")).toStrictEqual([
      '- text "Settings"',
      '- button "Apple Account, Sign in to access your iCloud data, the App Store, Apple services, and more."',
      '- button "General"',
      '- button "Accessibility"',
      '- button "Action Button"',
      '- button "Apple Intelligence & Siri"',
      '- button "Camera"',
      '- button "Home Screen & App Library"',
      '- button "Search"',
      '- button "StandBy"',
      '- button "Screen Time"',
      '- textbox "Search"',
    ]);
    // The General row is at 16,293 and 370×52 points.
    expect(screen.controls.find((control) => control.name === "General")).toStrictEqual({
      name: "General",
      nth: 0,
      rect: { height: 156, left: 48, top: 880, width: 1110 },
      role: "button",
      value: "",
    });
  }, 1000);

  it("leaves out the status bar and rows hidden under the bottom toolbar", async () => {
    expect.assertions(2);
    const names = readScreen(await fixture("settings"), SCALE).controls.map((control) => control.name);
    // Passcode is in the tree, scrolled under the search toolbar; a tap there would hit the search field.
    expect(names).not.toContain("Passcode");
    expect(names.filter((name) => /battery|AM$|PM$/u.test(name))).toStrictEqual([]);
  }, 1000);

});

describe("readScreen on switches and fields", () => {
  it("reads switches with their state and taps them on the toggle, not the label", async () => {
    expect.assertions(3);
    const screen = readScreen(await fixture("keyboards"), SCALE);
    expect(screen.where).toBe("Keyboards");
    expect(screen.text.split("\n").filter((line) => line.startsWith("- switch")).slice(0, 3)).toStrictEqual([
      '- switch "Character Preview": on',
      '- switch "Haptic Feedback": off',
      '- switch "Sound": on',
    ]);
    expect(screen.controls.find((control) => control.name === "Haptic Feedback")).toStrictEqual({
      name: "Haptic Feedback",
      nth: 0,
      rect: { height: 84, left: 915, top: 1285, width: 189 },
      role: "switch",
      value: "off",
    });
  }, 1000);

  it("names the back button, says a row's value once, and drops disabled chevrons and rows off screen", async () => {
    expect.assertions(4);
    const screen = readScreen(await fixture("keyboards"), SCALE),
      names = screen.controls.map((control) => control.name);
    expect(screen.text.split("\n").slice(0, 5)).toStrictEqual([
      '- button "General"',
      '- text "Keyboards"',
      '- button "Keyboards, 2"',
      '- text "Text Replacement"',
      '- button "One-Handed Keyboard, Off"',
    ]);
    expect(names).not.toContain("chevron");
    // Below the screen's bottom edge, at 849 to 902 points.
    expect(names).not.toContain("Show Math Results");
    expect(names).toContain("Show Predictions Inline");
  }, 1000);

});

describe("readScreen on fields and repeats", () => {
  it("reads a field's text and leaves out the keyboard and what it covers", async () => {
    expect.assertions(4);
    const screen = readScreen(await fixture("search"), SCALE),
      names = screen.controls.map((control) => control.name);
    expect(screen.text).toContain('- textbox "Search": Wi');
    expect(screen.controls.find((control) => control.role === "textbox")?.value).toBe("Wi");
    expect(names).not.toContain("Q");
    // Its row sits under the keyboard, at 864 points.
    expect(names).not.toContain("Game Center");
  }, 1000);

  it("numbers controls that share a name and drops one reported twice in the same place", () => {
    expect.assertions(1);
    expect(readScreen(REPEATS, 1).controls.map((control) => `${control.name} ${String(control.nth)} ${String(control.rect.top)}`)).toStrictEqual([
      "Delete 0 100",
      "Delete 1 300",
    ]);
  }, 1000);

  it("refuses something that isn't a view hierarchy", () => {
    expect.assertions(2);
    expect(() => readScreen({ axElement: { label: "no kind" } }, 1)).toThrow("Maestro's driver answered with something that isn't a view hierarchy.");
    expect(() => readScreen({ axElement: node(0, "", [0, 0, 0, 0]) }, 1)).toThrow("The phone's view hierarchy has no app in it");
  }, 1000);
});

describe("phone gestures", () => {
  it("taps a control in the middle, in points, and reports where in pixels", async () => {
    expect.assertions(2);
    const found = locate({ name: "General", role: "button" }, readScreen(await fixture("settings"), SCALE), SCALE);
    expect(found.performed).toStrictEqual({ pointer: { left: 603, top: 958 }, rect: { height: 156, left: 48, top: 880, width: 1110 } });
    expect(clickCommands(found)).toBe('- tapOn:\n    point: "201,319"\n');
  }, 1000);

  it("taps a point target where it is, scaled to points", () => {
    expect.assertions(1);
    const found = locate({ point: { left: 300, top: 600 } }, readScreen(REPEATS, 1), SCALE);
    expect(clickCommands(found)).toBe('- tapOn:\n    point: "100,200"\n');
  }, 1000);

  it("says which control it couldn't find", async () => {
    expect.assertions(2);
    const screen = readScreen(await fixture("settings"), SCALE);
    expect(() => locate({ name: "Wi-Fi", role: "switch" }, screen, SCALE)).toThrow('No switch named "Wi-Fi" on the phone\'s screen.');
    expect(() => locate({ name: "General", nth: 1, role: "button" }, screen, SCALE)).toThrow('No button named "General" (number 2) on the phone\'s screen.');
  }, 1000);

});

describe("phone typing", () => {
  it("clears a field's old text before typing, and types safely quoted", async () => {
    expect.assertions(2);
    const field = locate({ name: "Search", role: "textbox" }, readScreen(await fixture("search"), SCALE), SCALE),
      empty = locate({ name: "Search", role: "textbox" }, readScreen(await fixture("settings"), SCALE), SCALE);
    // The field is 17,484 and 308×38 points: the tap is 44 in from its right, clear of its clear button,, 11 up from its bottom.
    expect(typeCommands(field, "Ge")).toBe('- tapOn:\n    point: "281,511"\n- eraseText: 2\n- inputText: "Ge"\n');
    expect(typeCommands(empty, 'Say "hi"\n')).toBe('- tapOn:\n    point: "201,822"\n- inputText: "Say \\"hi\\"\\n"\n');
  }, 1000);

  it("taps a tall text box at the end of its last line, so erasing removes all its old text", () => {
    expect.assertions(2);
    const notes = {
        axElement: {
          ...node(0, "", [0, 0, 0, 0]),
          children: [{ ...node(2, "Notes", [0, 0, 402, 874]), children: [{ ...node(52, "Note", [20, 100, 300, 200]), value: "Alex Morgan" }] }],
        },
      },
      field = locate({ name: "Note", role: "textbox" }, readScreen(notes, SCALE), SCALE);
    // Not the middle (170,200), which would put the cursor inside the text: 276 across, 289 down.
    expect(typeCommands(field, "Alex Reed")).toBe('- tapOn:\n    point: "276,289"\n- eraseText: 11\n- inputText: "Alex Reed"\n');
    expect(typed(field)).toStrictEqual({ pointer: { left: 828, top: 867 }, rect: { height: 600, left: 60, top: 300, width: 900 } });
  }, 1000);

  it("types text that looks like a Maestro script literally, never running it", () => {
    expect.assertions(2);
    expect(typeYaml(`Total \${amount}`)).toBe(`- inputText: "Total \\\\\${amount}"\n`);
    // A backslash typed before it stays a backslash: Maestro only unescapes the one added.
    expect(typeYaml(`a\\\${b}`)).toBe(`- inputText: "a\\\\\\\\\${b}"\n`);
  }, 1000);

});

describe("phone scrolling, keys and flows", () => {
  it("scrolls by dragging up through the middle, never further than most of the screen", () => {
    expect.assertions(2);
    expect(scrollYaml(600, PHONE, SCALE)).toBe('- swipe:\n    start: "201,537"\n    end: "201,337"\n    duration: 800\n');
    expect(scrollYaml(-9000, PHONE, SCALE)).toBe('- swipe:\n    start: "201,131"\n    end: "201,743"\n    duration: 800\n');
  }, 1000);

  it("presses keys by Maestro's names, goes back with an edge swipe, and names the keys it has", () => {
    expect.assertions(3);
    expect(pressYaml("return", PHONE)).toBe("- pressKey: Enter\n");
    expect(pressYaml("Back", PHONE)).toBe('- swipe:\n    start: "2,437"\n    end: "322,437"\n    duration: 800\n');
    expect(() => pressYaml("Escape", PHONE)).toThrow('The phone has no "Escape" key. It can press Back, Enter, Backspace, Home, Lock, Volume Up and Volume Down.');
  }, 1000);

  it("writes a flow for the app, its id quoted", () => {
    expect.assertions(1);
    expect(flow("com.apple.Preferences", "- pressKey: Home\n")).toBe('appId: "com.apple.Preferences"\n---\n- pressKey: Home\n');
  }, 1000);
});

describe(pickDevice, () => {
  const LIST = {
    devices: {
      "com.apple.CoreSimulator.SimRuntime.iOS-18-6": [],
      "com.apple.CoreSimulator.SimRuntime.iOS-26-5": [{ name: "iPhone 17 Pro", state: "Booted", udid: "C541E3C8" }],
    },
  };

  it("takes the booted simulator, or the one asked for when it is booted", () => {
    expect.assertions(2);
    expect(pickDevice(LIST, null)).toBe("C541E3C8");
    expect(pickDevice(LIST, "C541E3C8")).toBe("C541E3C8");
  }, 1000);

  it("says what to do when none is booted or the one asked for isn't", () => {
    expect.assertions(2);
    expect(() => pickDevice({ devices: {} }, null)).toThrow("No iOS simulator is booted. Boot one (open -a Simulator) or pass a device UDID.");
    expect(() => pickDevice(LIST, "ABC")).toThrow("Simulator ABC isn't booted. Boot it first: xcrun simctl boot ABC");
  }, 1000);
});

describe(pngSize, () => {
  it("reads a screenshot's size from its header", async () => {
    expect.assertions(2);
    const png = await encodePng({ format: "grey", height: 2, pixels: new Uint8Array(6), width: 3 });
    expect(pngSize(png)).toStrictEqual({ height: 2, width: 3 });
    expect(() => pngSize(new Uint8Array(24))).toThrow("The simulator's screenshot isn't a PNG.");
  }, 1000);
});

describe(parseLine, () => {
  it("reads Maestro's replies and skips its log lines", () => {
    expect.assertions(4);
    expect(parseLine('{"jsonrpc":"2.0","id":3,"result":{"content":[{"type":"text","text":"done"}],"isError":false}}')).toStrictEqual({ id: "3", text: "done" });
    expect(parseLine('{"jsonrpc":"2.0","id":4,"result":{"content":[{"type":"text","text":"Device became unreachable"}],"isError":true}}')).toStrictEqual({
      id: "4",
      text: new Error("Device became unreachable"),
    });
    expect(parseLine('{"jsonrpc":"2.0","id":5,"error":{"code":-32601,"message":"Method not found"}}')).toStrictEqual({ id: "5", text: new Error("Method not found") });
    expect(parseLine("INFO kotlin-logging: initializing...")).toBeNull();
  }, 1000);
});
