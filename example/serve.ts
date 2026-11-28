/**
 * Serves the example app (example/app) on a free local port: what Quentin's own tests and
 * the README demo film. Static files through node:http, so it needs nothing installed. The
 * app is three small files, read when serving starts: each serve shows the files as they
 * are then, and answering never waits on the disk.
 */
import { readFile, readdir } from "node:fs/promises";
import { createServer } from "node:http";
import { once } from "node:events";
import path from "node:path";

interface Served {
  close: () => Promise<void>;
  /** The app's address, ending in "/". */
  url: string;
}

/** The app's files by their url path ("/app.css"), with their type. */
type Files = ReadonlyMap<string, { body: Buffer; type: string }>;

type Server = ReturnType<typeof createServer>;

/** What to answer a request with. */
interface Reply {
  body: Buffer | string;
  headers: Record<string, number | string>;
  status: number;
}

const APP = path.join(import.meta.dirname, "app"),
  /* Port 0 asks the system for any free port, so parallel runs never collide. */
  ANY_FREE_PORT = 0,
  HOST = "127.0.0.1",
  INDEX = "/index.html",
  OK = 200,
  NOT_FOUND = 404,
  NOT_ALLOWED = 405,
  TYPES: Readonly<Record<string, string>> = {
    ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".svg": "image/svg+xml",
  },
  /**
   * Reads the app's files.
   * @returns {Promise<Files>} Each file by its url path.
   */
  readApp = async (): Promise<Files> => {
    const names = await readdir(APP),
      files = await Promise.all(
        names.map(async (name) => {
          const body = await readFile(path.join(APP, name));
          return [`/${name}`, { body, type: TYPES[path.extname(name)] ?? "application/octet-stream" }] as const;
        }),
      );
    return new Map(files);
  },
  /**
   * The url path a request asks for; "/" is the app's page.
   * @param {string} url - The request's url: a path and maybe a query.
   * @returns {string} The path.
   */
  pathOf = (url: string): string => {
    const { pathname } = new URL(url, `http://${HOST}`);
    if (pathname === "/") {
      return INDEX;
    }
    return pathname;
  },
  /**
   * A plain-text refusal.
   * @param {number} status - The HTTP status.
   * @param {string} message - What went wrong.
   * @returns {Reply} The reply.
   */
  refusal = (status: number, message: string): Reply => ({
    body: message,
    headers: { "content-type": "text/plain; charset=utf-8" },
    status,
  }),
  /**
   * The headers for one of the app's files.
   * @param {{ body: Buffer; type: string }} file - The file and its type.
   * @returns {Record<string, number | string>} Its type and length, and no caching.
   */
  headersFor = (file: { body: Buffer; type: string }): Record<string, number | string> => ({
    /* A film must show the app as it is now, not as a browser remembers it. */
    "cache-control": "no-store",
    "content-length": file.body.length,
    "content-type": file.type,
  }),
  /**
   * What to answer a request with: one of the app's files, or why not.
   * @param {Files} files - The app.
   * @param {string} method - The request's method.
   * @param {string} url - The request's url.
   * @returns {Reply} The reply.
   */
  reply = (files: Files, method: string, url: string): Reply => {
    const file = files.get(pathOf(url));
    if (method !== "GET" && method !== "HEAD") {
      return refusal(NOT_ALLOWED, "Only GET and HEAD.");
    }
    if (!file) {
      return refusal(NOT_FOUND, "Not found.");
    }
    if (method === "HEAD") {
      return { body: "", headers: headersFor(file), status: OK };
    }
    return { body: file.body, headers: headersFor(file), status: OK };
  },
  /**
   * The address a listening server answers on.
   * @param {Server} server - The server.
   * @returns {string} Its url, ending in "/".
   */
  urlOf = (server: Server): string => {
    const address = server.address();
    if (address === null || typeof address === "string") {
      throw new Error("The example server is not listening on a port.");
    }
    return `http://${HOST}:${String(address.port)}/`;
  },
  /**
   * Stops serving, without waiting for the browser's idle connections to time out.
   * @param {Server} server - The server.
   * @returns {Promise<void>} Resolves once closed.
   */
  stopServing = async (server: Server): Promise<void> => {
    const closed = once(server, "close");
    server.close();
    server.closeAllConnections();
    await closed;
  },
  /**
   * Serves the example app until closed.
   * @returns {Promise<Served>} Its url, and a way to stop serving.
   */
  serveExample = async (): Promise<Served> => {
    const files = await readApp(),
      server = createServer((request, response) => {
        const answer = reply(files, request.method ?? "GET", request.url ?? "/");
        response.writeHead(answer.status, answer.headers);
        response.end(answer.body);
      }),
      listening = once(server, "listening");
    server.listen(ANY_FREE_PORT, HOST);
    await listening;
    return {
      close: async () => {
        await stopServing(server);
      },
      url: urlOf(server),
    };
  };

export { reply, serveExample };
export type { Served };
