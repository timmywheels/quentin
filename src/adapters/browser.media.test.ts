import type { Performed, Store, Surface } from "#contracts/plugins";
import { describe, expect, it } from "vitest";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { browser } from "#adapters/browser";
import { folderStore } from "#core/store";
import os from "node:os";
import path from "node:path";
import { run } from "#core/exec";
import { serveExample } from "#example/serve";

/* The timeline's shapes, as the surface hands them over. */
type Screen = Awaited<ReturnType<Surface["read"]>>;
type Point = NonNullable<Performed["pointer"]>;
type Rect = NonNullable<Performed["rect"]>;

/** What filming the example showed, gathered so the test asserts on plain facts. */
interface Filmed {
  /** The "Add customer" buttons on the first screen, with whether each box looks like a button's. */
  add: { nth: number; sensible: boolean }[];
  clicked: Performed;
  /** Where clicking "Add customer" should land: the middle of the box `read` gave. */
  middleOfAdd: Point | null;
  recording: { kinds: string[]; path: string; seconds: number };
  savedText: string;
  screenshot: { path: string; stored: boolean };
}

const VIEWPORT = { height: 900, width: 1440 },
  /**
   * Fills in and saves the new customer form, the way the README's demo does.
   * @param {Surface} surface - The open surface, on the form.
   * @param {Store} store - Where the screenshot goes.
   * @returns {Promise<Screen>} The screen after saving.
   */
  fillAndSave = async (surface: Surface, store: Store): Promise<Screen> => {
    await surface.settle();
    await surface.act({ kind: "type", target: { name: "Name", role: "textbox" }, text: "Alex Reed" });
    await surface.act({ kind: "type", target: { name: "Phone", role: "textbox" }, text: "555-0199" });
    await surface.act({ kind: "click", target: { name: "Save", role: "button" } });
    await surface.settle();
    const saved = await surface.read(store);
    return saved;
  },
  /**
   * Serves the example app and gives the work a fresh browser and a store of its own, then
   * cleans up, stopping the browser too when the work failed before it could.
   * @param {(surface: Surface, url: string, store: Store) => Promise<Found>} work - What to film.
   * @returns {Promise<Found>} What the work found.
   */
  filming = async <Found>(work: (surface: Surface, url: string, store: Store) => Promise<Found>): Promise<Found> => {
    const served = await serveExample(),
      folder = await mkdtemp(path.join(os.tmpdir(), "quentin-browser-test-")),
      store = folderStore(folder),
      surface = browser();
    try {
      return await work(surface, served.url, store);
    } catch (error) {
      await surface.stop(store).catch(() => null);
      throw error;
    } finally {
      await served.close();
      await rm(folder, { force: true, recursive: true });
    }
  },
  /**
   * The middle of a screen's "Add customer" button, in whole pixels, as the surface reports pointers.
   * @param {Screen} screen - A screen read from the list.
   * @returns {Point | null} Its middle, or null when the button isn't there.
   */
  middleOfAdd = (screen: Screen): Point | null => {
    const add = screen.controls.find((control) => control.name === "Add customer");
    if (!add) {
      return null;
    }
    return { left: Math.round(add.rect.left + add.rect.width / 2), top: Math.round(add.rect.top + add.rect.height / 2) };
  },
  /**
   * Opens the example and reads its first screen.
   * @param {Surface} surface - A browser surface, not yet open.
   * @param {string} url - The example app.
   * @param {Store} store - Where the screenshot goes.
   * @returns {Promise<Screen>} The customer list.
   */
  openList = async (surface: Surface, url: string, store: Store): Promise<Screen> => {
    await surface.open(url);
    await surface.settle();
    const list = await surface.read(store);
    return list;
  },
  /**
   * Where to click "Add customer" by point.
   * @param {Screen} screen - A screen read from the list.
   * @returns {Point} The middle of the button.
   */
  pointAtAdd = (screen: Screen): Point => {
    const point = middleOfAdd(screen);
    if (!point) {
      throw new Error("The list has no Add customer button.");
    }
    return point;
  },
  /**
   * What ffprobe says about a recording: its streams' kinds and how long it lasts.
   * @param {string} file - The recording.
   * @returns {Promise<{ kinds: string[]; seconds: number }>} Its stream kinds and duration in seconds.
   */
  probe = async (file: string): Promise<{ kinds: string[]; seconds: number }> => {
    const entries = async (show: string): Promise<string[]> => {
        const output = await run("ffprobe", ["-v", "error", "-show_entries", show, "-of", "csv=p=0", file]);
        return output.trim().split("\n");
      },
      [kinds, duration] = await Promise.all([entries("stream=codec_type"), entries("format=duration")]);
    return { kinds, seconds: Number(duration[0]) };
  },
  /**
   * Whether a box is the size of a button and sits on screen.
   * @param {Rect} rect - The box.
   * @returns {boolean} True when it does.
   */
  sensible = (rect: Rect): boolean =>
    rect.width >= 40 &&
    rect.width <= 400 &&
    rect.height >= 30 &&
    rect.height <= 100 &&
    rect.left >= 0 &&
    rect.top >= 0 &&
    rect.left + rect.width <= VIEWPORT.width &&
    rect.top + rect.height <= VIEWPORT.height,
  /**
   * Films adding a customer to the example app and gathers what the surface reported.
   * @param {Surface} surface - A browser surface, not yet open.
   * @param {string} url - The example app.
   * @param {Store} store - Where screenshots and footage go.
   * @returns {Promise<Filmed>} The facts.
   */
  addCustomer = async (surface: Surface, url: string, store: Store): Promise<Filmed> => {
    const list = await openList(surface, url, store),
      clicked = await surface.act({ kind: "click", target: { name: "Add customer", role: "button" } }),
      saved = await fillAndSave(surface, store),
      footage = await surface.stop(store),
      shot = await stat(store.path(list.screenshot)),
      recording = await probe(store.path(footage));
    return {
      add: list.controls
        .filter((control) => control.role === "button" && control.name === "Add customer")
        .map((control) => ({ nth: control.nth, sensible: sensible(control.rect) })),
      clicked,
      middleOfAdd: middleOfAdd(list),
      recording: { ...recording, path: footage.path },
      savedText: saved.text,
      screenshot: { path: list.screenshot.path, stored: shot.size > 0 },
    };
  };

describe(browser, () => {
  it("films adding a customer: reads the screen, acts on it, and stores the footage", { timeout: 60_000 }, async () => {
    expect.hasAssertions();
    const filmed = await filming(addCustomer);
    expect(filmed).toMatchObject({
      add: [{ nth: 0, sensible: true }],
      recording: { kinds: ["video"], path: "footage.webm" },
      screenshot: { path: "screens/1.png", stored: true },
    });
    expect(filmed.clicked.pointer).toStrictEqual(filmed.middleOfAdd);
    expect(filmed.savedText).toContain("Alex Reed");
    expect(filmed.savedText).toContain("Customer added");
    expect(filmed.recording.seconds).toBeGreaterThan(2);
  });

  it("records a failed action plainly and still saves the footage", { timeout: 60_000 }, async () => {
    expect.assertions(2);
    await filming(async (surface, url, store) => {
      await surface.open(url);
      await expect(surface.act({ kind: "click", target: { name: "Send report", role: "button" } })).rejects.toThrow(
        'button "Send report" is not on screen.',
      );
      await expect(surface.stop(store)).resolves.toMatchObject({ path: "footage.webm" });
    });
  });
});

describe("browser's other actions", () => {
  it("acts by point, key, wheel and pause", { timeout: 60_000 }, async () => {
    expect.hasAssertions();
    await filming(async (surface, url, store) => {
      const point = pointAtAdd(await openList(surface, url, store)),
        performed = [
          await surface.act({ kind: "click", target: { point } }),
          await surface.act({ key: "Tab", kind: "press" }),
          await surface.act({ kind: "scroll", pixels: 200 }),
          await surface.act({ kind: "wait", ms: 100 }),
        ],
        form = await surface.read(store);
      expect(performed.map(({ at: _at, ...where }) => where)).toStrictEqual([{ pointer: point }, {}, {}, {}]);
      // Only the click reaches for something, so only it says when the mouse got there.
      expect(performed.map((done) => typeof done.at)).toStrictEqual(["number", "undefined", "undefined", "undefined"]);
      expect(form.text).toContain('heading "New customer"');
      await surface.stop(store);
    });
  });

  it("points without pressing, and waits for a control until it is on screen or the time is up", { timeout: 60_000 }, async () => {
    expect.hasAssertions();
    await filming(async (surface, url, store) => {
      const list = await openList(surface, url, store),
        pointed = await surface.act({ kind: "point", target: { name: "Add customer", role: "button" } }),
        still = await surface.read(store);
      expect(pointed.pointer).toStrictEqual(middleOfAdd(list));
      expect(still.text).not.toContain('heading "New customer"');
      await expect(surface.act({ kind: "wait", ms: 2000, until: { name: "Add customer", role: "button" } })).resolves.toStrictEqual({});
      await expect(surface.act({ kind: "wait", ms: 300, until: { name: "Send report", role: "button" } })).rejects.toThrow(
        'button "Send report" wasn\'t on screen within 300ms.',
      );
      await surface.stop(store);
    });
  });

  it("says plainly when there is nothing to stop", { timeout: 10_000 }, async () => {
    expect.assertions(2);
    const surface = browser(),
      store = folderStore(os.tmpdir());
    expect(surface.now()).toBe(0);
    await expect(surface.stop(store)).rejects.toThrow("The browser never opened a page, so there is no footage to save.");
  });
});
