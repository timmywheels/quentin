/**
 * Maestro, the phone's hands and eyes. One `maestro mcp` session lasts the whole run, so a
 * tap costs a round trip rather than a Maestro start-up. Taps, typing and swipes go through
 * its `run` tool as flow YAML (phone-flow.ts). The screen is read from the XCTest driver
 * that session starts in the simulator, which reports each element's kind: Maestro's own
 * outputs drop it, and without kinds there are no roles.
 */
import { flow } from "#adapters/phone-flow";
import { messageOf } from "#core/errors";
import { rpc } from "#adapters/phone-rpc";
import { run } from "#core/exec";
import { spawn } from "node:child_process";

interface Maestro {
  /** The screen's view hierarchy, with element kinds, as the driver's JSON. */
  hierarchy: () => Promise<unknown>;
  /** Runs flow commands (YAML, without the header) on the app; throws when one fails. */
  run: (commands: string) => Promise<void>;
  /** Ends the session, and stops the driver when this session started it. */
  stop: () => Promise<void>;
}

/** One running `maestro mcp`: its tools, and how to stop it. */
interface Link {
  call: (name: string, args: Record<string, unknown>) => Promise<string>;
  kill: () => void;
}

interface MaestroOptions {
  app: string;
  binary: string;
  device: string;
}

/*
 * Maestro's iOS driver listens here unless told otherwise, and `maestro mcp` never tells
 * it: its .xctestrun sets no port. Only localhost can reach it.
 */
const DRIVER = "http://127.0.0.1:22087/viewHierarchy",
  /** Far past any real call: the first starts the driver in the simulator, which takes ~20s. */
  CALL_TIMEOUT_MS = 90_000,
  /** What the MCP handshake says: a version Maestro's server accepts. */
  PROTOCOL = "2024-11-05",
  /**
   * Finds this simulator's Maestro driver among running processes.
   * @param {string} device - The simulator's UDID.
   * @returns {string[]} Arguments for pgrep and pkill.
   */
  driverProcess = (device: string): string[] => ["-f", `maestro-driver-ios.*id=${device}`],
  /**
   * Whether Maestro's driver is already running on the simulator.
   * @param {string} device - The simulator's UDID.
   * @returns {Promise<boolean>} True when it is.
   */
  driverRunning = async (device: string): Promise<boolean> => {
    try {
      await run("pgrep", driverProcess(device));
      return true;
    } catch {
      return false;
    }
  },
  /**
   * The JSON a response carries, or why there is none.
   * @param {Response} response - The driver's answer.
   * @returns {Promise<unknown>} The parsed body.
   */
  jsonOf = async (response: Response): Promise<unknown> => {
    if (!response.ok) {
      throw new Error(`Maestro's driver answered ${String(response.status)}: ${await response.text()}`);
    }
    const body: unknown = await response.json();
    return body;
  },
  /**
   * Asks the driver for the view hierarchy.
   * @param {string} app - The bundle id, so the driver reads that app.
   * @returns {Promise<unknown>} The hierarchy's JSON.
   */
  fetchTree = async (app: string): Promise<unknown> => {
    const response = await fetch(DRIVER, {
      body: JSON.stringify({ appIds: [app], excludeKeyboardElements: false }),
      headers: { "content-type": "application/json" },
      method: "POST",
    });
    return jsonOf(response);
  },
  /**
   * Whether an error says the driver has gone. A Maestro session never gets it back: only a
   * new session starts a new one.
   * @param {unknown} error - What a call threw.
   * @returns {boolean} True when the driver is unreachable.
   */
  unreachable = (error: unknown): boolean => /unreachable/iu.test(messageOf(error)),
  /**
   * Stops this simulator's driver.
   * @param {string} device - The simulator's UDID.
   * @returns {Promise<void>} Resolves once stopped, or when none was running.
   */
  stopDriver = async (device: string): Promise<void> => {
    await run("pkill", driverProcess(device)).catch(() => null);
  },
  /**
   * Starts `maestro mcp`, says hello, and starts the driver in the simulator.
   * @param {MaestroOptions} options - The Maestro binary and the simulator.
   * @returns {Promise<Link>} The running session.
   */
  connect = async (options: MaestroOptions): Promise<Link> => {
    const server = spawn(options.binary, ["mcp", "--no-viewer"], { stdio: ["pipe", "pipe", "pipe"] }),
      channel = rpc(server, `Maestro (${options.binary})`),
      link: Link = {
        call: async (name, args) => {
          const answer = await channel.call("tools/call", { arguments: { device_id: options.device, ...args }, name }, CALL_TIMEOUT_MS);
          return answer;
        },
        kill: () => {
          server.kill();
        },
      };
    try {
      await channel.call("initialize", { capabilities: {}, clientInfo: { name: "quentin", version: "1" }, protocolVersion: PROTOCOL }, CALL_TIMEOUT_MS);
      channel.notify("notifications/initialized");
      // Any tool call starts the driver; inspect_screen is the cheapest one.
      await link.call("inspect_screen", {});
    } catch (error) {
      link.kill();
      throw error;
    }
    return link;
  },
  /**
   * Opens a Maestro session on a simulator, with its driver running. When the driver dies
   * (it does, now and then, mid-run), the session is started again and the call repeated.
   * @param {MaestroOptions} options - The app, the Maestro binary and the simulator.
   * @returns {Promise<Maestro>} The session.
   */
  startMaestro = async (options: MaestroOptions): Promise<Maestro> => {
    const owned = !(await driverRunning(options.device)),
      /* Replaced when the driver dies and the session starts again. */
      current = { link: await connect(options) },
      tool = async (name: string, args: Record<string, unknown> = {}): Promise<string> => {
      try {
        const answer = await current.link.call(name, args);
        return answer;
      } catch (error) {
        if (!unreachable(error)) {
          throw error;
        }
        current.link.kill();
        await stopDriver(options.device);
        current.link = await connect(options);
        return current.link.call(name, args);
      }
    };
    return {
      hierarchy: async () => {
        try {
          return await fetchTree(options.app);
        } catch {
          // A driver that crashed comes back only when Maestro next asks it something.
          await tool("inspect_screen");
          return fetchTree(options.app);
        }
      },
      run: async (commands) => {
        await tool("run", { yaml: flow(options.app, commands) });
      },
      stop: async () => {
        current.link.kill();
        // A driver left running holds the simulator; one that was there before is someone else's.
        if (owned) {
          await stopDriver(options.device);
        }
      },
    };
  };

export { startMaestro };
export type { Maestro };
