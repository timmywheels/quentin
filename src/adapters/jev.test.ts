import { HttpResponse, http } from "msw";
import { describe, expect, it, onTestFinished } from "vitest";
import { fieldsOf } from "#core/json";
import { jev } from "#adapters/jev";
import { setupServer } from "msw/node";

interface Canned {
  body: Record<string, unknown>;
  status?: number;
}

interface Seen {
  body: Record<string, unknown>;
  headers: Record<string, string>;
}

const ENDPOINT = "https://ai-gateway.vercel.sh/v4/ai/evaluation-model",
  judge = jev({ apiKey: "gateway-key" }),
  questions = {
    done: { ask: "Is the new customer on screen?", type: "boolean" },
    next: { ask: "Which control comes next?", options: { c1: "Click Add customer", c2: "Click Settings" }, type: "choice" },
  } as const,
  /* Fakes the gateway for one test: each request gets the next response (the last repeats), and what was sent is kept. */
  answer = (responses: Canned[]): Seen[] => {
    const seen: Seen[] = [],
      server = setupServer(
        http.post(ENDPOINT, async ({ request }) => {
          seen.push({ body: fieldsOf(await request.json()), headers: Object.fromEntries(request.headers) });
          const next = responses[seen.length - 1] ?? responses.at(-1) ?? { body: {}, status: 500 };
          return HttpResponse.json(next.body, { headers: { "retry-after": "0" }, status: next.status ?? 200 });
        }),
      );
    server.listen({ onUnhandledRequest: "error" });
    onTestFinished(() => {
      server.close();
    });
    return seen;
  },
  answers = (done: Record<string, unknown>, next: Record<string, unknown>): Canned => ({ body: { answers: { done, next } } });

describe("jev's request", () => {
  it("asks every question in one request over the gateway's protocol", async () => {
    expect.assertions(2);
    const seen = answer([answers({ probability: 0.2, type: "boolean" }, { choice: "c1", probabilities: { c1: 0.8, c2: 0.2 }, type: "choice" })]);
    await judge.judge({ where: "/customers" }, questions);
    expect(seen[0]?.headers).toMatchObject({
      "ai-evaluation-model-specification-version": "4",
      "ai-gateway-auth-method": "api-key",
      "ai-gateway-protocol-version": "0.0.1",
      "ai-model-id": "typesafe-ai/jev",
      authorization: "Bearer gateway-key",
      "content-type": "application/json",
    });
    expect(seen[0]?.body).toStrictEqual({
      questions: {
        done: { instructions: "Is the new customer on screen?", type: "boolean" },
        next: { criteria: { c1: "Click Add customer", c2: "Click Settings" }, instructions: "Which control comes next?", type: "choice" },
      },
      state: { where: "/customers" },
    });
  }, 5000);

  it("names its model on every judgment, and can call another", async () => {
    expect.assertions(2);
    const seen = answer([answers({ probability: 0.5, type: "boolean" }, { choice: "c1", probabilities: { c1: 1, c2: 0 }, type: "choice" })]),
      other = jev({ apiKey: "gateway-key", model: "typesafe-ai/jev-mini" });
    await other.judge({}, questions);
    expect(other.model).toBe("typesafe-ai/jev-mini");
    expect(seen[0]?.headers["ai-model-id"]).toBe("typesafe-ai/jev-mini");
  }, 5000);

  it("tries again while the gateway is busy, and says why when it gives up", async () => {
    expect.assertions(3);
    const busy = { body: { error: { message: "Rate limit exceeded", type: "rate_limit_exceeded" } }, status: 429 },
      seen = answer([busy, answers({ probability: 1, type: "boolean" }, { choice: "c1", probabilities: { c1: 1, c2: 0 }, type: "choice" }), busy]);
    await expect(judge.judge({}, questions)).resolves.toMatchObject({ done: { value: true } });
    await expect(judge.judge({}, questions)).rejects.toThrow("Jev answered 429: rate_limit_exceeded: Rate limit exceeded");
    expect(seen).toHaveLength(6);
  }, 5000);
});

describe("jev's answers", () => {
  it("turns a probability of yes into an answer and how sure it is", async () => {
    expect.assertions(2);
    answer([
      answers({ probability: 0.2, type: "boolean" }, { choice: "c2", probabilities: { c1: 0.35, c2: 0.65 }, type: "choice" }),
      answers({ probability: 0.75, type: "boolean" }, { choice: "c1", probabilities: { c1: 0.9 }, type: "choice" }),
    ]);
    await expect(judge.judge({}, questions)).resolves.toStrictEqual({
      done: { probability: 0.8, value: false },
      next: { probabilities: { c1: 0.35, c2: 0.65 }, value: "c2" },
    });
    await expect(judge.judge({}, questions)).resolves.toStrictEqual({
      done: { probability: 0.75, value: true },
      next: { probabilities: { c1: 0.9, c2: 0 }, value: "c1" },
    });
  }, 5000);

  it("refuses a choice it didn't offer, or one without probabilities", async () => {
    expect.assertions(2);
    answer([
      answers({ probability: 0.5, type: "boolean" }, { choice: "c7", probabilities: { c7: 1 }, type: "choice" }),
      answers({ probability: 0.5, type: "boolean" }, { choice: "c1", type: "choice" }),
    ]);
    await expect(judge.judge({}, questions)).rejects.toThrow(`Jev's answer to "next" isn't one it was asked for: "c7".`);
    await expect(judge.judge({}, questions)).rejects.toThrow(`Jev's answer to "next" came without probabilities.`);
  }, 5000);

  it("refuses a choice's probability that isn't a number from 0 to 1, so it can't pass as sure", async () => {
    expect.assertions(3);
    answer([
      answers({ probability: 0.5, type: "boolean" }, { choice: "c1", probabilities: { c1: "high", c2: 0 }, type: "choice" }),
      answers({ probability: 0.5, type: "boolean" }, { choice: "c1", probabilities: { c1: null, c2: 0 }, type: "choice" }),
      answers({ probability: 0.5, type: "boolean" }, { choice: "c1", probabilities: { c1: 1.4, c2: 0 }, type: "choice" }),
    ]);
    await expect(judge.judge({}, questions)).rejects.toThrow(`Jev's answer to "next: c1" has no probability between 0 and 1.`);
    await expect(judge.judge({}, questions)).rejects.toThrow(`Jev's answer to "next: c1" has no probability between 0 and 1.`);
    await expect(judge.judge({}, questions)).rejects.toThrow(`Jev's answer to "next: c1" has no probability between 0 and 1.`);
  }, 5000);

  it("says which question went unanswered", async () => {
    expect.assertions(1);
    answer([{ body: { answers: { next: { choice: "c1", probabilities: { c1: 1, c2: 0 }, type: "choice" } } } }]);
    await expect(judge.judge({}, questions)).rejects.toThrow(`Jev didn't answer "done".`);
  }, 5000);
});
