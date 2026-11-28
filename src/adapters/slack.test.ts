import { HttpResponse, http } from "msw";
import { describe, expect, it, onTestFinished } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { folderStore } from "#core/store";
import path from "node:path";
import { renderedGuide } from "#adapters/guide.fixture";
import { setupServer } from "msw/node";
import { slack } from "#adapters/slack";
import { tmpdir } from "node:os";

interface Call {
  authorization: string | null;
  fields: Record<string, string>;
  method: string;
}

interface Upload {
  bytes: number[];
  url: string;
}

const ABOUT = { timeline: "add-customer", title: "Add a customer" },
  PERMALINK = "https://acme.slack.com/files/U0BOT/F001/add-customer.mp4",
  sink = slack({ channel: "C0FILMS", token: "xoxb-test" }),
  /* What Slack answers each Web API method with, in its documented shapes. */
  answers = (method: string, fields: Record<string, string>): Record<string, unknown> => {
    const answer: Record<string, Record<string, unknown>> = {
      "files.completeUploadExternal": { files: JSON.parse(fields.files ?? "[]") as unknown, ok: true },
      "files.getUploadURLExternal": { file_id: `F-${fields.filename ?? ""}`, ok: true, upload_url: `https://files.slack.com/upload/v1/${fields.filename ?? ""}` },
      "files.info": { file: { id: fields.file, name: "add-customer.mp4", permalink: PERMALINK }, ok: true },
    };
    return answer[method] ?? { error: "unknown_method", ok: false };
  },
  /* The files the message was completed with. */
  postedFiles = (calls: Call[]): unknown => JSON.parse(calls.find((call) => call.method === "files.completeUploadExternal")?.fields.files ?? "[]"),
  /* Fakes Slack for one test, keeping every Web API call and upload; `refuse` makes one method fail. */
  fakeSlack = (refuse: Record<string, Record<string, unknown>> = {}): { calls: Call[]; uploads: Upload[] } => {
    const calls: Call[] = [],
      uploads: Upload[] = [],
      server = setupServer(
        http.post("https://slack.com/api/:method", async ({ params, request }) => {
          const method = String(params.method),
            fields = Object.fromEntries(new URLSearchParams(await request.text()));
          calls.push({ authorization: request.headers.get("authorization"), fields, method });
          return HttpResponse.json(refuse[method] ?? answers(method, fields));
        }),
        http.post("https://files.slack.com/upload/v1/:name", async ({ request }) => {
          uploads.push({ bytes: [...new Uint8Array(await request.arrayBuffer())], url: request.url });
          return new HttpResponse("OK", { status: 200 });
        }),
      );
    server.listen({ onUnhandledRequest: "error" });
    onTestFinished(() => {
      server.close();
    });
    return { calls, uploads };
  },
  /* A store holding a film and its captions, in a temp folder removed after the test. */
  rendered = async (): Promise<{ outputs: { asset: { path: string; sha256: string }; format: string }[]; store: ReturnType<typeof folderStore> }> => {
    const root = await mkdtemp(path.join(tmpdir(), "quentin-slack-test-")),
      store = folderStore(root);
    onTestFinished(async () => {
      await rm(root, { force: true, recursive: true });
    });
    return {
      outputs: [
        { asset: await store.put("renders/add-customer.mp4", Uint8Array.of(1, 2, 3, 4)), format: "mp4" },
        { asset: await store.put("renders/add-customer.vtt", Uint8Array.of(87, 69, 66)), format: "vtt" },
      ],
      store,
    };
  };

describe(slack, () => {
  it("uploads each output, posts them in one message naming the film, and links to the film", async () => {
    expect.assertions(4);
    const { calls, uploads } = fakeSlack(),
      { outputs, store } = await rendered();
    await expect(sink.publish(outputs, ABOUT, store)).resolves.toStrictEqual({ url: PERMALINK });
    // The two files upload side by side, so their calls may arrive in either order.
    expect(calls.slice(0, 2).toSorted((left, right) => String(left.fields.filename).localeCompare(String(right.fields.filename)))).toStrictEqual([
      { authorization: "Bearer xoxb-test", fields: { filename: "add-customer.mp4", length: "4" }, method: "files.getUploadURLExternal" },
      { authorization: "Bearer xoxb-test", fields: { filename: "add-customer.vtt", length: "3" }, method: "files.getUploadURLExternal" },
    ]);
    expect(uploads.toSorted((left, right) => left.url.localeCompare(right.url))).toStrictEqual([
      { bytes: [1, 2, 3, 4], url: "https://files.slack.com/upload/v1/add-customer.mp4" },
      { bytes: [87, 69, 66], url: "https://files.slack.com/upload/v1/add-customer.vtt" },
    ]);
    expect(calls.slice(2)).toStrictEqual([
      {
        authorization: "Bearer xoxb-test",
        fields: {
          channel_id: "C0FILMS",
          files: '[{"id":"F-add-customer.mp4","title":"Add a customer (mp4)"},{"id":"F-add-customer.vtt","title":"Add a customer (vtt)"}]',
          initial_comment: "New film: Add a customer",
        },
        method: "files.completeUploadExternal",
      },
      { authorization: "Bearer xoxb-test", fields: { file: "F-add-customer.mp4" }, method: "files.info" },
    ]);
  }, 5000);
});

describe("slack, with a guide", () => {
  it("posts a guide's screenshots in the same message, after it", async () => {
    expect.assertions(1);
    const { calls } = fakeSlack(),
      { output, store } = await renderedGuide();
    await sink.publish([output], ABOUT, store);
    expect(postedFiles(calls)).toStrictEqual([
      { id: "F-add-customer.md", title: "Add a customer (md)" },
      { id: "F-list.png", title: "Add a customer (add-customer/list.png)" },
      { id: "F-form.png", title: "Add a customer (add-customer/form.png)" },
      { id: "F-named.png", title: "Add a customer (add-customer/named.png)" },
      { id: "F-filled.png", title: "Add a customer (add-customer/filled.png)" },
    ]);
  }, 5000);
});

describe("slack, when it can't post", () => {
  it("says what to do when the app isn't in the channel", async () => {
    expect.assertions(1);
    fakeSlack({ "files.completeUploadExternal": { error: "not_in_channel", ok: false } });
    const { outputs, store } = await rendered();
    await expect(sink.publish(outputs, ABOUT, store)).rejects.toThrow(
      "Slack files.completeUploadExternal: not_in_channel. Add the Slack app to the channel first: /invite @your-app in the channel.",
    );
  }, 5000);

  it("names the scope the app is missing", async () => {
    expect.assertions(1);
    fakeSlack({ "files.getUploadURLExternal": { error: "missing_scope", needed: "files:write", ok: false, provided: "chat:write" } });
    const { outputs, store } = await rendered();
    await expect(sink.publish(outputs, ABOUT, store)).rejects.toThrow(
      "Slack files.getUploadURLExternal: missing_scope. The Slack app needs the files:write scope.",
    );
  }, 5000);

  it("says so when there is nothing to post", async () => {
    expect.assertions(1);
    const { store } = await rendered();
    await expect(sink.publish([], ABOUT, store)).rejects.toThrow("There is nothing to publish: no outputs were given.");
  }, 5000);
});
