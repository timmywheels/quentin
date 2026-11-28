import { describe, expect, it } from "vitest";
import { rpc } from "#adapters/phone-rpc";
import { spawn } from "node:child_process";

/*
 * A real child process speaking JSON-RPC over stdio, as `maestro mcp` does: it logs a line
 * that isn't JSON first, answers "echo" with its params, "fail" with a tool error, ignores
 * "hang", and exits on "quit".
 */
const SERVER = String.raw`
process.stdout.write("INFO starting up\n");
let buffer = "";
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  const lines = buffer.split("\n");
  buffer = lines.pop();
  for (const line of lines) {
    const { id, method, params } = JSON.parse(line);
    if (method === "echo") process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify(params) }] } }) + "\n");
    if (method === "fail") process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: "Device became unreachable" }], isError: true } }) + "\n");
    if (method === "quit") process.exit(3);
  }
});`,
  start = (): ReturnType<typeof rpc> & { kill: () => void } => {
    const server = spawn(process.execPath, ["-e", SERVER], { stdio: ["pipe", "pipe", "pipe"] });
    return {
      ...rpc(server, "Test server"),
      kill: () => {
        server.kill();
      },
    };
  };

describe(rpc, () => {
  it("matches each reply to its call, past the server's log lines", async () => {
    expect.assertions(2);
    const channel = start();
    await expect(channel.call("echo", { word: "one" }, 5000)).resolves.toBe('{"word":"one"}');
    await expect(channel.call("echo", { word: "two" }, 5000)).resolves.toBe('{"word":"two"}');
    channel.kill();
  }, 10_000);

  it("rejects with the error a reply carries", async () => {
    expect.assertions(1);
    const channel = start();
    await expect(channel.call("fail", {}, 5000)).rejects.toThrow("Test server failed at fail: Device became unreachable");
    channel.kill();
  }, 10_000);

  it("gives up on a call nobody answers", async () => {
    expect.assertions(1);
    const channel = start();
    await expect(channel.call("hang", {}, 200)).rejects.toThrow("Test server failed at hang: nothing came within 0.2 seconds");
    channel.kill();
  }, 10_000);

  it("fails the waiting call, and every later one, when the server exits", async () => {
    expect.assertions(2);
    const channel = start();
    await expect(channel.call("quit", {}, 5000)).rejects.toThrow("Test server stopped (exit 3).");
    await expect(channel.call("echo", {}, 5000)).rejects.toThrow("Test server stopped (exit 3).");
  }, 10_000);
});
