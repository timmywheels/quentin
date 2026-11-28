/**
 * The iOS simulator as a Surface: an app on a booted simulator, driven through Maestro and
 * filmed with the simulator's own screen recorder. Positions are reported in the
 * recording's pixels, so the cursor, camera and highlights land on the footage exactly.
 * It draws nothing and leaves the simulator as it found it: nothing is erased, shut down
 * or reconfigured, and the app it launched is quit when the run stops.
 */
import type { Action, AssetRef, Size } from "#formats/timeline";
import type { Performed, Store, Surface } from "#contracts/plugins";
import { clickCommands, locate, pressYaml, scrollYaml, typeCommands, typed } from "#adapters/phone-gestures";
import { deviceWith, launch, openUrl, pngSize, record, screenshot, terminate } from "#adapters/phone-simctl";
import { mkdtemp, rm } from "node:fs/promises";
import { untilShown, untilStill, waitFor } from "#adapters/phone-wait";
import os from "node:os";
import path from "node:path";
import { readScreen } from "#adapters/phone-screen";
import { startMaestro } from "#adapters/phone-maestro";

interface PhoneOptions {
  /** The app's bundle id. */
  app: string;
  /** A simulator's UDID; default: the booted one. */
  device?: string;
  /** The Maestro binary; default: where Maestro's installer puts it. */
  maestro?: string;
}

/* Named from the functions that make them, so this file imports each helper once. */
type Maestro = Awaited<ReturnType<typeof startMaestro>>;
type PhoneScreen = ReturnType<typeof readScreen>;
type Recording = Awaited<ReturnType<typeof record>>;

/** What `begin` sets up before the recording starts. */
interface Setup {
  device: string;
  /** Scratch space for the recording and screenshots on their way into the store. */
  folder: string;
  maestro: Maestro;
}

/** Everything a run holds between `open` and `stop`. */
interface Session extends Setup {
  /** The screen in points: what Maestro's coordinates are in. */
  points: Size;
  recording: Recording;
  /** Pixels per point. */
  scale: number;
  /** How many screens have been read: each gets the next number. */
  shots: number;
  /** When the recording started, on `performance.now()`'s clock. */
  startedAt: number;
  /** The recording's size in pixels. */
  viewport: Size;
}

/** A cold launch on a simulator draws its first screen within a few seconds; this is plenty. */
const APP_START_MS = 15_000,
  DEFAULT_MAESTRO = path.join(os.homedir(), ".maestro", "bin", "maestro"),
  NEXT = 1,
  /** Read as is: the screen's size in points doesn't depend on the scale. */
  POINTS = 1,
  /** A screen that never stops changing (a spinner, a ticking clock) mustn't hold the run. */
  SETTLE_LIMIT_MS = 5000,
  /**
   * Stops recording, stores the footage and puts everything back: Maestro and its driver
   * stopped, the app quit, the scratch folder gone.
   * @param {Session} run - The session.
   * @param {string} app - The bundle id.
   * @param {Store} store - Where the footage goes.
   * @returns {Promise<AssetRef>} The footage.
   */
  finish = async (run: Session, app: string, store: Store): Promise<AssetRef> => {
    try {
      await run.recording.stop();
      return await store.take("footage.mp4", run.recording.file);
    } finally {
      await run.maestro.stop();
      await terminate(run.device, app);
      await rm(run.folder, { force: true, recursive: true });
    }
  },
  /**
   * The app's screen right now.
   * @param {Session} run - The session.
   * @returns {Promise<PhoneScreen>} The screen, positions in the recording's pixels.
   */
  screenOf = async (run: Session): Promise<PhoneScreen> => readScreen(await run.maestro.hierarchy(), run.scale),
  /**
   * Waits until the screen stops changing.
   * @param {Session} run - The session.
   * @returns {Promise<void>} Resolves once still, or after the limit.
   */
  settled = async (run: Session): Promise<void> => {
    await untilStill(async () => JSON.stringify(await screenOf(run)), SETTLE_LIMIT_MS);
  },
  /**
   * Saves a screenshot into the store as the next numbered screen.
   * @param {Session} run - The session.
   * @param {Store} store - Where it goes.
   * @returns {Promise<AssetRef>} The stored screenshot.
   */
  shoot = async (run: Session, store: Store): Promise<AssetRef> => {
    run.shots += NEXT;
    const bytes = await screenshot(run.device, path.join(run.folder, `${String(run.shots)}.png`));
    return store.put(`screens/${String(run.shots)}.png`, bytes);
  },
  /**
   * Launches the app and, when there is one, opens a deep link in it.
   * @param {string} device - The simulator.
   * @param {string} app - The bundle id.
   * @param {string} url - A deep link, or "" or the bundle id for the app's first screen.
   * @returns {Promise<void>} Resolves once open.
   */
  start = async (device: string, app: string, url: string): Promise<void> => {
    await launch(device, app);
    if (url !== "" && url !== app) {
      await openUrl(device, url);
    }
  },
  /**
   * Measures the screen, starts recording, then launches the app, so the footage starts
   * with the app opening rather than with Maestro's driver coming up.
   * @param {Setup} setup - What `begin` set up.
   * @param {string} app - The bundle id.
   * @param {string} url - A deep link, or "" or the bundle id for none.
   * @returns {Promise<Session>} The live session.
   */
  film = async (setup: Setup, app: string, url: string): Promise<Session> => {
    const viewport = pngSize(await screenshot(setup.device, path.join(setup.folder, "size.png"))),
      { points } = readScreen(await setup.maestro.hierarchy(), POINTS),
      recording = await record(setup.device, path.join(setup.folder, "footage.mp4")),
      startedAt = performance.now();
    try {
      await start(setup.device, app, url);
    } catch (error) {
      await recording.stop();
      throw error;
    }
    return { ...setup, points, recording, scale: viewport.width / points.width, shots: 0, startedAt, viewport };
  },
  /**
   * Films in a new scratch folder, removing it when the film can't start.
   * @param {Omit<Setup, "folder">} parts - The simulator and Maestro.
   * @param {string} app - The bundle id.
   * @param {string} url - A deep link, or "" or the bundle id for none.
   * @returns {Promise<Session>} The live session.
   */
  filmIn = async (parts: Omit<Setup, "folder">, app: string, url: string): Promise<Session> => {
    const folder = await mkdtemp(path.join(os.tmpdir(), "quentin-phone-"));
    try {
      return await film({ ...parts, folder }, app, url);
    } catch (error) {
      await rm(folder, { force: true, recursive: true });
      throw error;
    }
  },
  /**
   * Starts a session: Maestro first, since its driver takes a while to come up, then the film.
   * @param {PhoneOptions} options - The app, simulator and Maestro.
   * @param {string} url - A deep link, or "" or the bundle id for the app's first screen.
   * @returns {Promise<Session>} The live session.
   */
  begin = async (options: PhoneOptions, url: string): Promise<Session> => {
    const device = await deviceWith(options.app, options.device ?? null),
      maestro = await startMaestro({ app: options.app, binary: options.maestro ?? DEFAULT_MAESTRO, device });
    try {
      return await filmIn({ device, maestro }, options.app, url);
    } catch (error) {
      await maestro.stop();
      throw error;
    }
  },
  /**
   * Reads the screen's text, or "" while there is no app on it to read (it is still launching).
   * @param {Session} run - The session.
   * @returns {() => Promise<string>} The reader.
   */
  textOf =
    (run: Session): (() => Promise<string>) =>
    async () => {
      try {
        const { text } = await screenOf(run);
        return text;
      } catch {
        return "";
      }
    },
  /**
   * Taps or types on a target, or points at it: finds it, and touches nothing.
   * @param {Session} run - The session.
   * @param {Extract<Action, { kind: "click" | "point" | "type" }>} action - The action.
   * @returns {Promise<Performed>} Where the target was and the finger landed.
   */
  touch = async (run: Session, action: Extract<Action, { kind: "click" | "point" | "type" }>): Promise<Performed> => {
    const found = locate(action.target, await screenOf(run), run.scale);
    if (action.kind === "point") {
      return found.performed;
    }
    if (action.kind === "type") {
      await run.maestro.run(typeCommands(found, action.text));
      return typed(found);
    }
    await run.maestro.run(clickCommands(found));
    return found.performed;
  },
  /**
   * Does one action on the phone.
   * @param {Session} run - The session.
   * @param {Action} action - What to do.
   * @returns {Promise<Performed>} What happened, for the timeline.
   */
  perform = async (run: Session, action: Action): Promise<Performed> => {
    switch (action.kind) {
      case "click":
      case "point":
      case "type": {
        return touch(run, action);
      }
      case "scroll": {
        await run.maestro.run(scrollYaml(action.pixels, run.points, run.scale));
        return {};
      }
      case "press": {
        await run.maestro.run(pressYaml(action.key, run.points));
        return {};
      }
      case "wait": {
        await waitFor(action, async (target) => locate(target, await screenOf(run), run.scale));
        return {};
      }
      case "upload": {
        throw new Error("The phone can't upload: it has no files to pick from.");
      }
      default: {
        throw new Error("The phone doesn't know that action.");
      }
    }
  },
  /**
   * An app on a booted iOS simulator, as a Surface.
   * @param {PhoneOptions} options - The app's bundle id, and optionally the simulator and Maestro binary.
   * @returns {Surface} The surface.
   */
  phone = (options: PhoneOptions): Surface => {
    /* The viewport outlives the session: record() reads it after stop() to write the timeline. */
    let session: Session | null = null,
      viewport: Size | null = null;
    const live = (): Session => {
      if (!session) {
        throw new Error("The phone isn't open: call open() first.");
      }
      return session;
    };
    return {
      act: async (action) => {
        const performed = await perform(live(), action);
        return performed;
      },
      actions: ["click", "point", "type", "scroll", "press", "wait"],
      kind: "phone",
      now: () => performance.now() - live().startedAt,
      open: async (url) => {
        const run = await begin(options, url);
        session = run;
        ({ viewport } = run);
        await untilShown(textOf(run), APP_START_MS);
        await settled(run);
      },
      read: async (store) => {
        const run = live(),
          [screen, screenshotRef] = await Promise.all([screenOf(run), shoot(run, store)]);
        run.points = screen.points;
        return { controls: screen.controls.map(({ name, nth, rect, role }) => ({ name, nth, rect, role })), focused: null, screenshot: screenshotRef, text: screen.text, where: screen.where };
      },
      settle: async () => {
        await settled(live());
      },
      stop: async (store) => {
        const run = live();
        try {
          return await finish(run, options.app, store);
        } finally {
          session = null;
        }
      },
      get viewport() {
        if (!viewport) {
          throw new Error("The phone hasn't been opened yet, so its screen size isn't known: call open() first.");
        }
        return viewport;
      },
    };
  };

export { phone };
export type { PhoneOptions };
