/**
 * JSON-RPC over a child process's stdin and stdout, one message per line: how an MCP
 * server (here `maestro mcp`) is spoken to. Replies are matched to calls by id; a server
 * that exits fails every call still waiting, and every call after.
 */
import { EventEmitter, once } from "node:events";
import { fieldsOf, isRecord } from "#core/json";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { messageOf } from "#core/errors";

interface Rpc {
  /** Calls a method and resolves with its reply's text, or rejects with its error. */
  call: (method: string, params: unknown, timeoutMs: number) => Promise<string>;
  notify: (method: string) => void;
}

const MS_PER_SECOND = 1000,
  NO_ONE = 0,
  FIRST_ID = 1,
  ID_STEP = 1,
  /**
   * The text of an MCP tool reply, or the error it carries.
   * @param {Record<string, unknown>} reply - A JSON-RPC response.
   * @returns {string | Error} The text, or what went wrong.
   */
  replyText = (reply: Record<string, unknown>): Error | string => {
    const result = fieldsOf(reply.result),
      parts: unknown[] = [result.content ?? []].flat(),
      text = parts
        .map((part) => fieldsOf(part).text)
        .filter((part) => typeof part === "string")
        .join("\n");
    if (isRecord(reply.error)) {
      return new Error(String(reply.error.message));
    }
    if (result.isError === true) {
      return new Error(text);
    }
    return text;
  },
  /**
   * The reply in one line of the server's output. Maestro logs to stdout too, so a line
   * that isn't a JSON-RPC reply is nothing.
   * @param {string} line - One line.
   * @returns {{ id: string; text: Error | string } | null} The reply's id and text.
   */
  parseLine = (line: string): { id: string; text: Error | string } | null => {
    try {
      const reply: unknown = JSON.parse(line);
      if (!isRecord(reply) || typeof reply.id !== "number") {
        return null;
      }
      return { id: String(reply.id), text: replyText(reply) };
    } catch {
      return null;
    }
  },
  /**
   * Splits a stream into lines and hands each to `onLine`.
   * @param {NodeJS.ReadableStream} stream - The output.
   * @param {(line: string) => void} onLine - Called per complete line.
   * @returns {void}
   */
  eachLine = (stream: NodeJS.ReadableStream, onLine: (line: string) => void): void => {
    let buffer = "";
    stream.on("data", (chunk: Buffer) => {
      const lines = (buffer + chunk.toString()).split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        onLine(line);
      }
    });
  },
  /**
   * Waits for an event, but not forever. A timeout fails with a TimeoutError, which callers
   * tell apart from an "error" the emitter raised.
   * @param {EventEmitter} emitter - What announces it.
   * @param {string} event - Its name.
   * @param {number} timeoutMs - How long to wait.
   * @returns {Promise<unknown[]>} What came with it.
   */
  waitFor = async (emitter: EventEmitter, event: string, timeoutMs: number): Promise<unknown[]> => {
    try {
      const values: unknown[] = await once(emitter, event, { signal: AbortSignal.timeout(timeoutMs) });
      return values;
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        const late = new Error(`nothing came within ${String(timeoutMs / MS_PER_SECOND)} seconds`, { cause: error });
        late.name = "TimeoutError";
        throw late;
      }
      throw error;
    }
  },
  /**
   * Waits for the reply to one call.
   * @param {EventEmitter} replies - Where replies are announced, by id.
   * @param {number} id - The call's id.
   * @param {number} timeoutMs - How long to wait.
   * @returns {Promise<string>} The reply's text.
   */
  awaitReply = async (replies: EventEmitter, id: number, timeoutMs: number): Promise<string> => {
    const [text] = await waitFor(replies, String(id), timeoutMs);
    if (text instanceof Error) {
      throw text;
    }
    return String(text);
  },
  /**
   * Speaks JSON-RPC to a running server.
   * @param {ChildProcessWithoutNullStreams} server - The process.
   * @param {string} name - What it is, for error messages ("Maestro").
   * @returns {Rpc} Calls and notifications.
   */
  rpc = (server: ChildProcessWithoutNullStreams, name: string): Rpc => {
    let gone: Error | null = null,
      next = FIRST_ID;
    // oxlint-disable-next-line unicorn/prefer-event-target -- events.once rejects on an emitter's "error", which is how a dead server fails every waiting call.
    const replies = new EventEmitter(),
      write = (message: Record<string, unknown>): void => {
        server.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
      },
      fail = (error: Error): void => {
        gone = error;
        if (replies.listenerCount("error") > NO_ONE) {
          replies.emit("error", error);
        }
      };
    eachLine(server.stdout, (line) => {
      const reply = parseLine(line);
      if (reply) {
        replies.emit(reply.id, reply.text);
      }
    });
    server.on("error", (error) => {
      fail(new Error(`Couldn't run ${name}: ${error.message}`));
    });
    server.on("exit", (code) => {
      fail(new Error(`${name} stopped (exit ${String(code)}).`));
    });
    // A broken pipe means the server died: say so to every call instead of crashing the process.
    server.stdin.on("error", (error) => {
      fail(new Error(`${name} stopped listening: ${error.message}`));
    });
    return {
      call: async (method, params, timeoutMs) => {
        const id = next;
        next += ID_STEP;
        if (gone) {
          throw gone;
        }
        write({ id, method, params });
        try {
          return await awaitReply(replies, id, timeoutMs);
        } catch (error) {
          throw new Error(`${name} failed at ${method}: ${messageOf(error)}`, { cause: error });
        }
      },
      notify: (method) => {
        write({ method });
      },
    };
  };

export { parseLine, rpc, waitFor };
export type { Rpc };
