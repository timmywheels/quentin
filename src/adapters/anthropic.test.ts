import { HttpResponse, http } from "msw";
import { describe, expect, it, onTestFinished } from "vitest";
import { anthropic } from "#adapters/anthropic";
import { fieldsOf } from "#core/json";
import { setupServer } from "msw/node";

interface Canned {
  body: Record<string, unknown>;
  status?: number;
}

interface Seen {
  body: Record<string, unknown>;
  headers: Record<string, string>;
}

const ENDPOINT = "https://api.anthropic.com/v1/messages",
  MODEL = "claude-sonnet-4-5",
  PROBABILITY = { description: "How likely the answer is right, from 0 to 1.", maximum: 1, minimum: 0, type: "number" },
  claude = anthropic({ apiKey: "test-key", model: MODEL }),
  /* A reply in the Messages API's documented shape. */
  reply = (content: Record<string, unknown>[], stopReason = "end_turn"): Canned => ({
    body: {
      content,
      id: "msg_01",
      model: MODEL,
      role: "assistant",
      stop_reason: stopReason,
      stop_sequence: null,
      type: "message",
      usage: { input_tokens: 10, output_tokens: 20 },
    },
  }),
  text = (words: string): Record<string, unknown> => ({ text: words, type: "text" }),
  toolUse = (name: string, input: Record<string, unknown>): Canned => reply([{ id: "toolu_01", input, name, type: "tool_use" }], "tool_use"),
  /* An error in the API's documented shape. */
  apiError = (status: number, type: string, message: string): Canned => ({ body: { error: { message, type }, type: "error" }, status }),
  /* Fakes the API for one test: each request gets the next response (the last repeats), and what was sent is kept. */
  answer = (responses: Canned[]): Seen[] => {
    const seen: Seen[] = [],
      server = setupServer(
        http.post(ENDPOINT, async ({ request }) => {
          seen.push({ body: fieldsOf(await request.json()), headers: Object.fromEntries(request.headers) });
          const next = responses[seen.length - 1] ?? responses.at(-1) ?? apiError(500, "api_error", "No response planned.");
          // Retry-After 0 keeps the retry tests fast while going through the real backoff path.
          return HttpResponse.json(next.body, { headers: { "retry-after": "0" }, status: next.status ?? 200 });
        }),
      );
    server.listen({ onUnhandledRequest: "error" });
    onTestFinished(() => {
      server.close();
    });
    return seen;
  },
  questions = {
    done: { ask: "Is the new customer on screen?", type: "boolean" },
    next: { ask: "Which control comes next?", options: { c1: "Click Add customer", c2: "Click Settings", c3: "Scroll down" }, type: "choice" },
  } as const,
  /* The one tool the judge offers for `questions`. */
  JUDGE_TOOL = {
    description: "Gives the answer to every question, each with the probability that it is right.",
    input_schema: {
      additionalProperties: false,
      properties: {
        done: {
          additionalProperties: false,
          description: "Is the new customer on screen?",
          properties: { answer: { type: "boolean" }, probability: PROBABILITY },
          required: ["answer", "probability"],
          type: "object",
        },
        next: {
          additionalProperties: false,
          description: "Which control comes next?\n- c1: Click Add customer\n- c2: Click Settings\n- c3: Scroll down",
          properties: { answer: { enum: ["c1", "c2", "c3"], type: "string" }, probability: PROBABILITY },
          required: ["answer", "probability"],
          type: "object",
        },
      },
      required: ["done", "next"],
      type: "object",
    },
    name: "answer",
  },
  tools = [
    { description: "Clicks a control.", input: { properties: { name: { type: "string" } }, type: "object" }, name: "click" },
    { description: "Says the goal is reached.", input: { properties: {}, type: "object" }, name: "done" },
  ];

describe("anthropic write", () => {
  it("sends the prompt to the model and returns the text it wrote", async () => {
    expect.assertions(3);
    const seen = answer([reply([text("Open the customer list."), text(" Then add one.")])]);
    await expect(claude.write({ prompt: "Narrate this.", system: "Speak plainly." })).resolves.toBe("Open the customer list. Then add one.");
    expect(seen[0]?.headers).toMatchObject({ "anthropic-version": "2023-06-01", "content-type": "application/json", "x-api-key": "test-key" });
    expect(seen[0]?.body).toStrictEqual({
      max_tokens: 8192,
      messages: [{ content: "Narrate this.", role: "user" }],
      model: MODEL,
      system: "Speak plainly.",
    });
  }, 5000);

  it("refuses a reply cut off at the token limit", async () => {
    expect.assertions(1);
    answer([reply([text("Open the")], "max_tokens")]);
    await expect(claude.write({ prompt: "Narrate this." })).rejects.toThrow(`${MODEL} ran out of room (8192 tokens) before it finished.`);
  }, 5000);

  it("says when the model refused, and when it wrote no text, instead of returning nothing", async () => {
    expect.assertions(2);
    answer([reply([], "refusal"), reply([{ id: "toolu_01", input: {}, name: "draft", type: "tool_use" }], "tool_use")]);
    await expect(claude.write({ prompt: "Narrate this." })).rejects.toThrow(`${MODEL} refused to answer (stop reason "refusal").`);
    await expect(claude.write({ prompt: "Narrate this." })).rejects.toThrow(`${MODEL} wrote nothing (stop reason "tool_use").`);
  }, 5000);
});

describe("anthropic call", () => {
  it("offers the tools and returns the one the model called", async () => {
    expect.assertions(3);
    const seen = answer([toolUse("click", { name: "Save" })]);
    await expect(claude.call({ prompt: "What next?", system: "Use the app.", tools })).resolves.toStrictEqual({ input: { name: "Save" }, tool: "click" });
    expect(seen[0]?.body.tools).toStrictEqual([
      { description: "Clicks a control.", input_schema: { properties: { name: { type: "string" } }, type: "object" }, name: "click" },
      { description: "Says the goal is reached.", input_schema: { properties: {}, type: "object" }, name: "done" },
    ]);
    expect(seen[0]?.body.system).toBe("Use the app.\nAlways answer by calling exactly one tool.");
  }, 5000);

  it("reminds a model that answered in words once", async () => {
    expect.assertions(2);
    const seen = answer([reply([text("I think Save.")]), toolUse("done", {})]);
    await expect(claude.call({ prompt: "What next?", tools })).resolves.toStrictEqual({ input: {}, tool: "done" });
    expect(seen[1]?.body.messages).toStrictEqual([{ content: "What next?\n\nAnswer by calling exactly one of the tools.", role: "user" }]);
  }, 5000);

  it("says so when the model answers in words twice", async () => {
    expect.assertions(2);
    const seen = answer([reply([text("I think Save.")])]);
    await expect(claude.call({ prompt: "What next?", tools })).rejects.toThrow(`${MODEL} answered in words twice instead of calling one of the tools.`);
    expect(seen).toHaveLength(2);
  }, 5000);

  it("refuses a tool it wasn't offered", async () => {
    expect.assertions(1);
    answer([toolUse("delete", {})]);
    await expect(claude.call({ prompt: "What next?", tools })).rejects.toThrow(
      `${MODEL} called "delete", which isn't one of the tools offered (click, done).`,
    );
  }, 5000);
});

describe("anthropic judge", () => {
  it("maps the answers, spreading what a choice left over across the other options", async () => {
    expect.assertions(2);
    const seen = answer([toolUse("answer", { done: { answer: false, probability: 0.9 }, next: { answer: "c1", probability: 0.7 } })]);
    await expect(claude.judge({ where: "/customers" }, questions)).resolves.toStrictEqual({
      done: { probability: 0.9, value: false },
      next: { probabilities: { c1: 0.7, c2: 0.15000000000000002, c3: 0.15000000000000002 }, value: "c1" },
    });
    expect(seen[0]?.body.messages).toStrictEqual([
      {
        content: 'The state:\n{\n  "where": "/customers"\n}\nThe questions, by key:\n- done: Is the new customer on screen?\n- next: Which control comes next?',
        role: "user",
      },
    ]);
  }, 5000);

  it("asks every question through one tool with an answer and probability each", async () => {
    expect.assertions(1);
    const seen = answer([toolUse("answer", { done: { answer: true, probability: 0.9 }, next: { answer: "c2", probability: 0.6 } })]);
    await claude.judge({}, questions);
    expect(seen[0]?.body.tools).toStrictEqual([JUDGE_TOOL]);
  }, 5000);

  it("refuses an option it didn't ask about", async () => {
    expect.assertions(1);
    answer([toolUse("answer", { done: { answer: true, probability: 0.9 }, next: { answer: "c9", probability: 0.7 } })]);
    await expect(claude.judge({}, questions)).rejects.toThrow(`The judge's answer to "next" isn't one it was asked for: "c9".`);
  }, 5000);

  it("refuses a probability outside 0 to 1", async () => {
    expect.assertions(1);
    answer([toolUse("answer", { done: { answer: true, probability: 90 }, next: { answer: "c1", probability: 0.7 } })]);
    await expect(claude.judge({}, questions)).rejects.toThrow(`The judge's answer to "done" has no probability between 0 and 1.`);
  }, 5000);
});

describe("anthropic errors", () => {
  it("tries again while the API is overloaded", async () => {
    expect.assertions(2);
    const seen = answer([apiError(529, "overloaded_error", "Overloaded"), apiError(500, "api_error", "Internal error"), reply([text("Hi.")])]);
    await expect(claude.write({ prompt: "Hello" })).resolves.toBe("Hi.");
    expect(seen).toHaveLength(3);
  }, 5000);

  it("gives up after four rate-limited attempts, saying why", async () => {
    expect.assertions(2);
    const seen = answer([apiError(429, "rate_limit_error", "Number of requests has exceeded your rate limit.")]);
    await expect(claude.write({ prompt: "Hello" })).rejects.toThrow(
      "Anthropic answered 429: rate_limit_error: Number of requests has exceeded your rate limit.",
    );
    expect(seen).toHaveLength(4);
  }, 5000);

  it("doesn't retry a request the API refuses", async () => {
    expect.assertions(2);
    const seen = answer([apiError(401, "authentication_error", "invalid x-api-key")]);
    await expect(claude.write({ prompt: "Hello" })).rejects.toThrow("Anthropic answered 401: authentication_error: invalid x-api-key");
    expect(seen).toHaveLength(1);
  }, 5000);
});
