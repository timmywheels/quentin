/**
 * The simulator itself, through `xcrun simctl`: which one is booted, the app's launch and
 * exit, screenshots, and the screen recording that becomes the footage.
 */
import { readFile, rm } from "node:fs/promises";
import { EventEmitter } from "node:events";
import type { Size } from "#formats/timeline";
import { fieldsOf } from "#core/json";
import { messageOf } from "#core/errors";
import { run } from "#core/exec";
import { spawn } from "node:child_process";
import { waitFor } from "#adapters/phone-rpc";

/** A process simctl runs: what `spawn` returns. */
type Child = ReturnType<typeof spawn>;

/** A screen recording in progress. */
interface Recording {
  /** The file it is writing. */
  file: string;
  /** Stops it and waits for the file to be finished. */
  stop: () => Promise<void>;
}

const NO_ONE = 0,
  START = 0,
  /** Recording takes a moment to start: it waits for the simulator's first frame. */
  RECORD_START_MS = 15_000,
  /** Finishing the file after SIGINT is quick; this only stops a stuck recorder hanging a run. */
  RECORD_STOP_MS = 30_000,
  /** Where a PNG's width and height sit: after the 8-byte signature and the IHDR chunk's header. */
  PNG_WIDTH_AT = 16,
  PNG_HEIGHT_AT = 20,
  PNG_SIGNATURE = "\u0089PNG",
  /**
   * The booted simulators' UDIDs in what `simctl list devices -j` printed.
   * @param {unknown} list - The parsed listing.
   * @returns {string[]} Their UDIDs.
   */
  bootedIn = (list: unknown): string[] =>
    Object.values(fieldsOf(fieldsOf(list).devices))
      .filter((runtime): runtime is unknown[] => Array.isArray(runtime))
      .flat()
      .map((device: unknown) => fieldsOf(device))
      .filter((device) => device.state === "Booted" && typeof device.udid === "string")
      .map((device) => String(device.udid)),
  /**
   * Picks the simulator to drive.
   * @param {unknown} list - What `simctl list devices booted -j` printed, parsed.
   * @param {string | null} wanted - A UDID asked for, or null for the booted one.
   * @returns {string} The UDID.
   */
  pickDevice = (list: unknown, wanted: string | null): string => {
    const booted = bootedIn(list),
      [first = ""] = booted;
    if (wanted !== null && !booted.includes(wanted)) {
      throw new Error(`Simulator ${wanted} isn't booted. Boot it first: xcrun simctl boot ${wanted}`);
    }
    if (wanted !== null) {
      return wanted;
    }
    if (first === "") {
      throw new Error("No iOS simulator is booted. Boot one (open -a Simulator) or pass a device UDID.");
    }
    return first;
  },
  /**
   * Runs a simctl command, saying which one failed and why.
   * @param {string[]} args - Arguments after `simctl`.
   * @returns {Promise<string>} What it printed.
   */
  simctl = async (args: string[]): Promise<string> => {
    try {
      return await run("xcrun", ["simctl", ...args]);
    } catch (error) {
      throw new Error(`simctl ${args.join(" ")}: ${messageOf(error)}`, { cause: error });
    }
  },
  /**
   * Finds the simulator to drive.
   * @param {string | null} wanted - A UDID asked for, or null for the booted one.
   * @returns {Promise<string>} Its UDID.
   */
  findDevice = async (wanted: string | null): Promise<string> =>
    pickDevice(JSON.parse(await simctl(["list", "devices", "booted", "-j"])), wanted),
  /**
   * Checks the app is on the simulator before anything else starts, so a missing app fails
   * in a moment rather than after Maestro has spent half a minute coming up.
   * @param {string} device - The simulator.
   * @param {string} app - The bundle id.
   * @returns {Promise<void>} Resolves when it is installed.
   */
  installed = async (device: string, app: string): Promise<void> => {
    try {
      await simctl(["get_app_container", device, app]);
    } catch (error) {
      throw new Error(`${app} isn't installed on simulator ${device}. Install it first: xcrun simctl install ${device} <path to the .app>`, { cause: error });
    }
  },
  /**
   * The simulator to drive, once it is known to have the app.
   * @param {string} app - The bundle id.
   * @param {string | null} wanted - A UDID asked for, or null for the booted one.
   * @returns {Promise<string>} The simulator's UDID.
   */
  deviceWith = async (app: string, wanted: string | null): Promise<string> => {
    const device = await findDevice(wanted);
    await installed(device, app);
    return device;
  },
  /**
   * Starts the app afresh, so every run begins from its first screen.
   * @param {string} device - The simulator.
   * @param {string} app - The bundle id.
   * @returns {Promise<void>} Resolves once launched.
   */
  launch = async (device: string, app: string): Promise<void> => {
    await simctl(["launch", "--terminate-running-process", device, app]);
  },
  /**
   * Quits the app. It may already have quit, which is fine.
   * @param {string} device - The simulator.
   * @param {string} app - The bundle id.
   * @returns {Promise<void>} Resolves once done.
   */
  terminate = async (device: string, app: string): Promise<void> => {
    await simctl(["terminate", device, app]).catch(() => "");
  },
  /**
   * Opens a link (a deep link into the app) on the simulator.
   * @param {string} device - The simulator.
   * @param {string} url - The link.
   * @returns {Promise<void>} Resolves once opened.
   */
  openUrl = async (device: string, url: string): Promise<void> => {
    await simctl(["openurl", device, url]);
  },
  /**
   * What the screen shows now, as a PNG at its full pixel size.
   * @param {string} device - The simulator.
   * @param {string} file - A scratch file to write it through; removed afterwards.
   * @returns {Promise<Uint8Array>} The PNG.
   */
  screenshot = async (device: string, file: string): Promise<Uint8Array> => {
    await simctl(["io", device, "screenshot", "--type=png", file]);
    const png = await readFile(file);
    await rm(file, { force: true });
    return png;
  },
  /**
   * A PNG's size, from its header.
   * @param {Uint8Array} png - The image.
   * @returns {Size} Its width and height in pixels.
   */
  pngSize = (png: Uint8Array): Size => {
    const bytes = Buffer.from(png);
    if (bytes.subarray(START, PNG_SIGNATURE.length).toString("latin1") !== PNG_SIGNATURE) {
      throw new Error("The simulator's screenshot isn't a PNG.");
    }
    return { height: bytes.readUInt32BE(PNG_HEIGHT_AT), width: bytes.readUInt32BE(PNG_WIDTH_AT) };
  },
  /**
   * Waits for a process to exit, or gives up after a while.
   * @param {Child} child - The process.
   * @param {number} ms - How long to wait.
   * @returns {Promise<boolean>} True when it exited in time.
   */
  exited = async (child: Child, ms: number): Promise<boolean> => {
    if (child.exitCode !== null || child.signalCode !== null) {
      return true;
    }
    try {
      await waitFor(child, "exit", ms);
      return true;
    } catch {
      return false;
    }
  },
  /**
   * Resolves when the recorder says it has started, and fails when it exits or stalls first.
   * @param {Child} recorder - `simctl io recordVideo`.
   * @returns {Promise<void>} Resolves once frames are being written.
   */
  started = async (recorder: Child): Promise<void> => {
    let said = "";
    // oxlint-disable-next-line unicorn/prefer-event-target -- events.once rejects on an emitter's "error", which is how a recorder that quits fails the wait.
    const news = new EventEmitter(),
      heard = (chunk: Buffer): void => {
        said += chunk.toString();
        if (/Recording started/iu.test(said)) {
          news.emit("started");
        }
      };
    recorder.stdout?.on("data", heard);
    recorder.stderr?.on("data", heard);
    recorder.once("exit", () => {
      // Only while `record` waits: a recording that ends later is reported by its stop().
      if (news.listenerCount("error") > NO_ONE) {
        news.emit("error", new Error(`it quit, saying "${said.trim()}"`));
      }
    });
    try {
      await waitFor(news, "started", RECORD_START_MS);
    } catch (error) {
      throw new Error(`The simulator didn't start recording: ${messageOf(error)}.`, { cause: error });
    }
  },
  /**
   * Starts recording the simulator's screen. A recorder outliving this process would leave
   * the simulator "already recording" until it reboots, so exit stops it too.
   * @param {string} device - The simulator.
   * @param {string} file - Where the video goes (.mp4).
   * @returns {Promise<Recording>} The recording, once its first frame is in.
   */
  record = async (device: string, file: string): Promise<Recording> => {
    const recorder = spawn("xcrun", ["simctl", "io", device, "recordVideo", "--codec=h264", "--force", file], {
        stdio: ["ignore", "pipe", "pipe"],
      }),
      orphaned = (): void => {
        recorder.kill("SIGINT");
      };
    process.once("exit", orphaned);
    try {
      await started(recorder);
    } catch (error) {
      process.off("exit", orphaned);
      recorder.kill("SIGINT");
      throw error;
    }
    return {
      file,
      stop: async () => {
        process.off("exit", orphaned);
        // SIGINT is how simctl is told to finish the file; any other signal leaves it unplayable.
        recorder.kill("SIGINT");
        if (!(await exited(recorder, RECORD_STOP_MS))) {
          recorder.kill("SIGKILL");
          throw new Error("The simulator's recording didn't finish.");
        }
      },
    };
  };

export { deviceWith, launch, openUrl, pickDevice, pngSize, record, screenshot, terminate };
export type { Recording };
