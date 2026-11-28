import type { AssetRef, Screen, Size } from "#formats/timeline";
import type { Performed, Store, Surface } from "#contracts/plugins";
import { describe, expect, it } from "vitest";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { folderStore } from "#core/store";
import { looksLike } from "#adapters/frames.fixture";
import os from "node:os";
import path from "node:path";
import { phone } from "#adapters/phone";
import { run } from "#core/exec";

/*
 * Drives Apple's Settings app, which every simulator has, on the booted simulator. Needs
 * Xcode's simulator, Maestro (~/.maestro/bin/maestro) and ffprobe. One run through the app
 * is shared by the tests below, each checking one part of it.
 */

/** What one run through Settings saw and kept. */
interface Journey {
  /** Back on the first screen, after the back gesture. */
  back: Screen;
  /** Which screen the footage shows just before the tap into General, and as the tap ends. */
  clock: { before: string; tapped: string };
  /** What ffprobe says about the footage's video stream: "video,width,height". */
  footage: string;
  footageRef: AssetRef;
  home: Screen;
  inside: Screen;
  /** The first screenshot's size in bytes. */
  shot: number;
  tapped: Performed;
  /** After typing "Wi" then "Ge" into the search field. */
  typed: Screen;
  /** After typing text Maestro would run as a script, were it not escaped. */
  scripted: Screen;
  /** When the tap into General began and ended, on the surface's clock. */
  times: { before: number; tapped: number };
  viewport: Size;
}

const SETTINGS = "com.apple.Preferences",
  GENERAL = { name: "General", role: "button" },
  SEARCH = { name: "Search", role: "textbox" },
  runs = new Map<string, Promise<Journey>>(),
  /* The video stream's kind and size, as ffprobe reads them from the footage. */
  probe = async (file: string): Promise<string> => {
    const stdout = await run("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=codec_type,width,height", "-of", "csv=p=0", file]);
    return stdout.trim();
  },
  /* Taps General and reads where it went. */
  visitGeneral = async (surface: Surface, store: Store): Promise<Pick<Journey, "inside" | "tapped" | "times">> => {
    const before = surface.now(),
      tapped = await surface.act({ kind: "click", target: GENERAL }),
      times = { before, tapped: surface.now() };
    await surface.settle();
    return { inside: await surface.read(store), tapped, times };
  },
  /* Types what Maestro would run as JavaScript, were it not escaped. */
  typeScript = async (surface: Surface, store: Store): Promise<Screen> => {
    await surface.act({ kind: "type", target: SEARCH, text: `\${1+1}` });
    await surface.settle();
    const scripted = await surface.read(store);
    return scripted;
  },
  /* Goes back, then types twice into the search field: the second replaces the first. */
  backAndType = async (surface: Surface, store: Store): Promise<Pick<Journey, "back" | "typed">> => {
    await surface.act({ key: "Back", kind: "press" });
    await surface.settle();
    const back = await surface.read(store);
    await surface.act({ kind: "type", target: SEARCH, text: "Wi" });
    await surface.act({ kind: "type", target: SEARCH, text: "Ge" });
    await surface.settle();
    return { back, typed: await surface.read(store) };
  },
  /* Which of the first two screens the footage shows at each moment. */
  screensAt = async (footage: string, store: Store, times: Journey["times"]): Promise<Journey["clock"]> => {
    const shots = { first: store.path({ path: "screens/1.png", sha256: "" }), second: store.path({ path: "screens/2.png", sha256: "" }) },
      [before, tapped] = await Promise.all([looksLike(footage, times.before, shots), looksLike(footage, times.tapped, shots)]);
    return { before, tapped };
  },
  /* Stops the recording and measures what it stored. The viewport is read after stopping, as record() does. */
  wrapUp = async (surface: Surface, store: Store, times: Journey["times"]): Promise<Pick<Journey, "clock" | "footage" | "footageRef" | "shot" | "viewport">> => {
    const footageRef = await surface.stop(store),
      shot = await stat(store.path({ path: "screens/1.png", sha256: "" })),
      footage = store.path(footageRef);
    return { clock: await screensAt(footage, store, times), footage: await probe(footage), footageRef, shot: shot.size, viewport: surface.viewport };
  },
  /* The whole run. A failure still stops the recording, so the simulator isn't left recording. */
  drive = async (surface: Surface, store: Store): Promise<Journey> => {
    await surface.open("");
    try {
      const home = await surface.read(store),
        visit = await visitGeneral(surface, store),
        later = await backAndType(surface, store),
        scripted = await typeScript(surface, store);
      return { ...visit, ...later, ...(await wrapUp(surface, store, visit.times)), home, scripted };
    } catch (error) {
      await surface.stop(store).catch(() => null);
      throw error;
    }
  },
  /* Runs through Settings in a scratch folder, removed afterwards. */
  film = async (): Promise<Journey> => {
    const folder = await mkdtemp(path.join(os.tmpdir(), "quentin-phone-test-"));
    try {
      return await drive(phone({ app: SETTINGS }), folderStore(folder));
    } finally {
      await rm(folder, { force: true, recursive: true });
    }
  },
  /* Keeps the run, so later tests read the same one. */
  remember = async (filming: Promise<Journey>): Promise<Journey> => {
    runs.set("settings", filming);
    const seen = await filming;
    return seen;
  },
  /* The one run every test reads: the first to ask starts it. */
  journey = async (): Promise<Journey> => {
    const seen = await (runs.get("settings") ?? remember(film()));
    return seen;
  };

describe("phone on Settings", () => {
  it("opens the app and reads its first screen, General among its rows", async () => {
    expect.assertions(3);
    const { home, viewport } = await journey(),
      general = home.controls.find((control) => control.name === "General");
    expect(home.where).toBe("Settings");
    expect(general?.role).toBe("button");
    // A row spans most of the screen's width, in the footage's pixels.
    expect(general?.rect.width).toBeGreaterThan(viewport.width / 2);
  }, 300_000);

  it("taps General in the middle and reads the General screen", async () => {
    expect.assertions(3);
    const { home, inside, tapped } = await journey(),
      rect = home.controls.find((control) => control.name === "General")?.rect;
    expect(tapped.rect).toStrictEqual(rect);
    expect(inside.where).toBe("General");
    expect(inside.controls.map((control) => control.name)).toContain("About");
  }, 300_000);

  it("goes back with the edge swipe, and typing replaces a field's text", async () => {
    expect.assertions(2);
    const { back, typed } = await journey();
    expect(back.where).toBe("Settings");
    expect(typed.text).toContain('- textbox "Search": Ge');
  }, 300_000);

});

describe("phone on Settings, typing and timing", () => {
  it("types text that looks like a Maestro script as it is", async () => {
    expect.assertions(1);
    const { scripted } = await journey();
    expect(scripted.text).toContain(`- textbox "Search": \${1+1}`);
  }, 300_000);

  it("times actions on the footage's clock: the frame at a moment shows the screen of that moment", async () => {
    expect.assertions(1);
    const { clock } = await journey();
    // Maestro's tap takes a couple of seconds to return; General is on screen well before it does.
    expect(clock).toStrictEqual({ before: "first", tapped: "second" });
  }, 300_000);

  it("stores the footage at the viewport's size, and the screenshots", async () => {
    expect.assertions(3);
    const { footage, footageRef, shot, viewport } = await journey();
    expect(footageRef.path).toBe("footage.mp4");
    expect(footage).toBe(`video,${String(viewport.width)},${String(viewport.height)}`);
    expect(shot).toBeGreaterThan(0);
  }, 300_000);

  it("says so when the app isn't installed, before starting anything", async () => {
    expect.assertions(2);
    const surface = phone({ app: "com.example.not-installed" });
    await expect(surface.open("")).rejects.toThrow("com.example.not-installed isn't installed on simulator");
    // Pgrep exits 1 when nothing matches: no recording was left running.
    await expect(run("pgrep", ["-f", "simctl io .* recordVideo"])).rejects.toThrow("pgrep failed: it exited with code 1");
  }, 300_000);
});
