import { describe, expect, it } from "vitest";
import { run, runBytes, runPrinted } from "#core/exec";

/* Node itself is the tool here: every machine that runs the suite has it, at this path. */
const NODE = process.execPath;

describe(run, () => {
  it("gives back what the tool printed, with arguments passed as is", async () => {
    expect.assertions(1);
    await expect(run(NODE, ["-e", "process.stdout.write(process.argv[1])", "$(echo no shell); rm -rf /"])).resolves.toBe("$(echo no shell); rm -rf /");
  }, 10_000);

  it("names the tool and the last line it printed to stderr when it fails", async () => {
    expect.assertions(1);
    await expect(run(NODE, ["-e", String.raw`console.error('first line\nInvalid argument'); process.exit(1)`])).rejects.toThrow(
      `${NODE} failed: Invalid argument`,
    );
  }, 10_000);

  it("gives the exit code when a tool fails without a word", async () => {
    expect.assertions(1);
    await expect(run(NODE, ["-e", "process.exit(3)"])).rejects.toThrow(`${NODE} failed: it exited with code 3`);
  }, 10_000);

  it("says a tool that isn't there isn't installed", async () => {
    expect.assertions(1);
    await expect(run("quentin-no-such-tool", [])).rejects.toThrow("quentin-no-such-tool failed: it isn't installed or isn't on the PATH (ENOENT)");
  }, 10_000);
});

describe(runPrinted, () => {
  it("gives back stdout and stderr", async () => {
    expect.assertions(1);
    await expect(runPrinted(NODE, ["-e", "process.stdout.write('out'); process.stderr.write('err')"])).resolves.toStrictEqual({ stderr: "err", stdout: "out" });
  }, 10_000);
});

describe(runBytes, () => {
  it("gives back stdout as bytes", async () => {
    expect.assertions(1);
    const bytes = await runBytes(NODE, ["-e", "process.stdout.write(Buffer.from([0, 255, 7]))"]);
    expect([...bytes]).toStrictEqual([0, 255, 7]);
  }, 10_000);
});
