/* oxlint-disable import/max-dependencies -- The config is where every plugin is wired together, so it imports each one. */
/**
 * The example's config: films the example app in a browser, voices the narration with the
 * Mac's own `say`, and writes an mp4, captions and a written guide. With ANTHROPIC_API_KEY
 * set, Claude drives the goal scenario and drafts the lines nobody wrote.
 */
import type { Director, Writer } from "quentin";
import { defineConfig, guide, noModel, plain, vtt, writerDirector } from "quentin";
import { addCustomer } from "./scenarios/add-customer";
import { addCustomerAgent } from "./scenarios/add-customer-agent";
import { anthropic } from "quentin/anthropic";
import { browser } from "quentin/browser";
import { exampleApp } from "./scenarios/app";
import { ffmpeg } from "quentin/ffmpeg";
import { folder } from "quentin/folder";
import path from "node:path";
import { say } from "quentin/say";
import { serveExample } from "./serve";

const MODEL = "claude-sonnet-5-5",
  app = exampleApp(serveExample),
  /**
   * Claude as the director of goal steps and the writer of the lines nobody wrote.
   * @param {string} apiKey - An Anthropic API key.
   * @returns {{ director: Director; writer: Writer }} The director and the writer.
   */
  claude = (apiKey: string): { director: Director; writer: Writer } => {
    const model = anthropic({ apiKey, model: MODEL });
    return { director: writerDirector(model), writer: model };
  },
  /**
   * Who drives goal steps and writes lines: Claude when there is a key. Without one, nobody:
   * the scripted scenario films as written, and the goal scenario says it needs a model.
   * @returns {{ director: Director; writer?: Writer }} The director, and the writer when there is one.
   */
  models = (): { director: Director; writer?: Writer } => {
    // oxlint-disable-next-line node/no-process-env -- The key is a secret, so it comes from the environment, never the file.
    const apiKey = process.env.ANTHROPIC_API_KEY ?? "";
    if (apiKey === "") {
      return { director: noModel() };
    }
    return claude(apiKey);
  };

export default defineConfig({
  ...models(),
  brand: { name: "Acme" },
  preset: plain(),
  renderers: [ffmpeg(), vtt(), guide()],
  scenarios: [addCustomer(app), addCustomerAgent(app)],
  sinks: { folder: folder(path.join(import.meta.dirname, "films")) },
  surfaces: { browser: () => browser() },
  voice: say(),
});
