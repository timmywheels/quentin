/**
 * A Slack channel as a Sink, through Slack's external upload flow: ask for an upload URL
 * per file, send the bytes there, then complete the upload into the channel with one
 * message. A guide's screenshots go in the same message, after it, since Slack can't show
 * the images its Markdown links to. The token is a bot token with files:write and files:read, and the bot must be
 * in the channel.
 */
import type { Output, Sink, Store } from "#contracts/plugins";
import { send, sendJson } from "#adapters/http";
import { companionsOf } from "#core/companions";
import { fieldsOf } from "#core/json";
import path from "node:path";

interface SlackOptions {
  /** The channel's id, such as "C0123456789" (not its name). */
  channel: string;
  /** A bot token ("xoxb-..."). */
  token: string;
}

/** A file Slack has received, ready to be shared. */
interface Uploaded {
  id: string;
  title: string;
}

const API = "https://slack.com/api",
  NOTHING = 0,
  /** What to do about the errors a setup gets wrong, by Slack's error code. */
  HINTS: Record<string, string> = {
    channel_not_found: "Use the channel's id (in its details, starting with C), and make sure the bot can see it.",
    invalid_auth: "The token isn't valid: use the bot token (xoxb-...) from the Slack app's OAuth page.",
    not_authed: "No token was sent.",
    not_in_channel: "Add the Slack app to the channel first: /invite @your-app in the channel.",
  },
  /**
   * What Slack's error means for whoever is setting it up.
   * @param {string} method - The Web API method called.
   * @param {Record<string, unknown>} body - Slack's answer, with ok false.
   * @returns {string} The message.
   */
  slackError = (method: string, body: Record<string, unknown>): string => {
    const code = String(body.error),
      hint = HINTS[code] ?? "";
    if (code === "missing_scope") {
      return `Slack ${method}: missing_scope. The Slack app needs the ${String(body.needed)} scope.`;
    }
    return [`Slack ${method}: ${code}.`, hint].filter((part) => part !== "").join(" ");
  },
  /**
   * A form field's value: strings as they are, anything else as JSON.
   * @param {unknown} value - The argument.
   * @returns {string} The field's text.
   */
  formValue = (value: unknown): string => {
    if (typeof value === "string") {
      return value;
    }
    return JSON.stringify(value);
  },
  /**
   * Calls a Web API method. Form-encoded, since files.getUploadURLExternal refuses JSON
   * bodies; objects and arrays go as JSON in their field.
   * @param {string} token - The bot token.
   * @param {string} method - The method, such as "files.info".
   * @param {Record<string, unknown>} fields - Its arguments.
   * @returns {Promise<Record<string, unknown>>} Slack's answer, when ok.
   */
  call = async (token: string, method: string, fields: Record<string, unknown>): Promise<Record<string, unknown>> => {
    const form = new URLSearchParams(Object.entries(fields).map(([key, value]) => [key, formValue(value)])),
      body = fieldsOf(
        await sendJson({
          init: {
            body: form,
            headers: { authorization: `Bearer ${token}`, "content-type": "application/x-www-form-urlencoded" },
            method: "POST",
          },
          url: `${API}/${method}`,
          vendor: "Slack",
        }),
      );
    if (body.ok !== true) {
      throw new Error(slackError(method, body));
    }
    return body;
  },
  /**
   * Sends one file to Slack: an upload URL for it, then its bytes.
   * @param {string} token - The bot token.
   * @param {{ bytes: Uint8Array; name: string; title: string }} file - Its bytes, file name and title in Slack.
   * @returns {Promise<Uploaded>} The file's id and title, to complete the upload with.
   */
  upload = async (token: string, file: { bytes: Uint8Array; name: string; title: string }): Promise<Uploaded> => {
    const { bytes } = file,
      { file_id: id, upload_url: url } = await call(token, "files.getUploadURLExternal", {
        filename: file.name,
        length: String(bytes.length),
      });
    if (typeof id !== "string" || typeof url !== "string") {
      throw new TypeError("Slack files.getUploadURLExternal answered without an upload URL.");
    }
    await send({ init: { body: bytes, headers: { "content-type": "application/octet-stream" }, method: "POST" }, url, vendor: "Slack's upload" });
    return { id, title: file.title };
  },
  /**
   * Sends one output to Slack, then the files it links to (a guide's screenshots).
   * @param {string} token - The bot token.
   * @param {{ output: Output; store: Store; title: string }} file - The output, where it is stored, and the film's title.
   * @returns {Promise<Uploaded[]>} The output's upload first, then its companions'.
   */
  uploadOutput = async (token: string, file: { output: Output; store: Store; title: string }): Promise<Uploaded[]> => {
    const { output, store, title } = file,
      [bytes, companions] = await Promise.all([store.get(output.asset), companionsOf(store, output)]);
    return Promise.all([
      upload(token, { bytes, name: path.basename(output.asset.path), title: `${title} (${output.format})` }),
      ...companions.map(async (companion) => {
        const sent = await upload(token, { bytes: companion.bytes, name: path.basename(companion.relative), title: `${title} (${companion.relative})` });
        return sent;
      }),
    ]);
  },
  /**
   * The link to a file in Slack.
   * @param {string} token - The bot token.
   * @param {string} id - The file's id.
   * @returns {Promise<string>} Its permalink.
   */
  permalink = async (token: string, id: string): Promise<string> => {
    const { file } = await call(token, "files.info", { file: id }),
      { permalink: link } = fieldsOf(file);
    if (typeof link !== "string") {
      throw new TypeError(`Slack files.info answered without a link to ${id}.`);
    }
    return link;
  },
  /**
   * A sink that posts outputs to a Slack channel, in one message naming the film.
   * @param {SlackOptions} options - The channel id and bot token.
   * @returns {Sink} The sink, which returns the permalink to the first output.
   */
  slack = (options: SlackOptions): Sink => ({
    publish: async (outputs, about, store) => {
      if (outputs.length === NOTHING) {
        throw new Error("There is nothing to publish: no outputs were given.");
      }
      const uploaded = await Promise.all(
          outputs.map(async (output) => {
            const sent = await uploadOutput(options.token, { output, store, title: about.title });
            return sent;
          }),
        ),
        files = uploaded.flat();
      await call(options.token, "files.completeUploadExternal", { channel_id: options.channel, files, initial_comment: `New film: ${about.title}` });
      return { url: await permalink(options.token, files[NOTHING]?.id ?? "") };
    },
  });

export { slack };
export type { SlackOptions };
