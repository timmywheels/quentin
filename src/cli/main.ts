#!/usr/bin/env node
/**
 * The `quentin` command. Everything it does is in run(), which tests call with their own
 * output; this file only connects it to the process.
 */
import { register } from "tsx/esm/api";
import { run } from "#cli/run";

/* Node's argv starts with node and this script; the command's own arguments follow. */
const OWN_ARGUMENTS = 2;

/* The config is TypeScript, and so are the scenarios it imports: tsx loads them under plain Node. */
// oxlint-disable-next-line vitest/require-hook -- The command's entry point, not a test: tsx must be registered before the config is imported.
register();

// oxlint-disable-next-line node/no-top-level-await -- The command's entry point: nothing requires it, and the process waits for the command.
process.exitCode = await run(process.argv.slice(OWN_ARGUMENTS), {
  cwd: process.cwd(),
  err: (text: string) => {
    process.stderr.write(text);
  },
  out: (text: string) => {
    process.stdout.write(text);
  },
});
