/**
 * Claude over the Messages API, as a Judge and a Writer. Plain fetch, no SDK, so Quentin
 * carries no vendor dependency. The judge asks every question in one call through a single
 * tool whose input schema holds an answer and a probability per question.
 */
import type { Answers, BooleanAnswer, ChoiceAnswer, Judge, Questions, Tool, ToolCall, WriteRequest, Writer } from "#contracts/models";
import { fieldsOf, isRecord } from "#core/json";
import { sendJson } from "#adapters/http";
import { spread } from "#adapters/anthropic-spread";

interface AnthropicOptions {
  apiKey: string;
  /** A Messages API model id, such as "claude-sonnet-4-5". */
  model: string;
}

/** The parts of a Messages API reply the adapters read. */
interface Reply {
  content: Record<string, unknown>[];
  stopReason: string;
}

const ENDPOINT = "https://api.anthropic.com/v1/messages",
  API_VERSION = "2023-06-01",
  MAX_TOKENS = 8192,
  ANSWER_TOOL = "answer",
  CERTAIN = 1,
  NO_OTHERS = 0,
  INDENT = 2,
  ONE_TOOL = "Always answer by calling exactly one tool.",
  REMINDER = "Answer by calling exactly one of the tools.",
  JUDGE_SYSTEM = [
    "You judge the state you are given, as a careful person would, and answer every question by calling the answer tool once.",
    "For each question give your answer and the probability, from 0 to 1, that your answer is right.",
  ].join(" "),
  /**
   * Reads a Messages API reply, refusing one that isn't shaped like the documented reply.
   * @param {unknown} body - The parsed response body.
   * @returns {Reply} Its content blocks and why it stopped.
   */
  readReply = (body: unknown): Reply => {
    const { content, stop_reason: stopReason } = fieldsOf(body);
    if (!Array.isArray(content) || !content.every((block) => isRecord(block))) {
      throw new Error("Anthropic answered without a content list.");
    }
    return { content, stopReason: String(stopReason) };
  },
  /**
   * Sends one Messages API request.
   * @param {AnthropicOptions} options - The key and model.
   * @param {Record<string, unknown>} body - Everything but the model and token limit.
   * @returns {Promise<Reply>} The reply.
   */
  messages = async (options: AnthropicOptions, body: Record<string, unknown>): Promise<Reply> => {
    const reply = readReply(
      await sendJson({
        init: {
          body: JSON.stringify({ max_tokens: MAX_TOKENS, model: options.model, ...body }),
          headers: { "anthropic-version": API_VERSION, "content-type": "application/json", "x-api-key": options.apiKey },
          method: "POST",
        },
        url: ENDPOINT,
        vendor: "Anthropic",
      }),
    );
    if (reply.stopReason === "max_tokens") {
      throw new Error(`${options.model} ran out of room (${String(MAX_TOKENS)} tokens) before it finished.`);
    }
    if (reply.stopReason === "refusal") {
      throw new Error(`${options.model} refused to answer (stop reason "refusal").`);
    }
    return reply;
  },
  /**
   * The request body for a prompt, with the system prompt when there is one.
   * @param {WriteRequest} request - The prompt and system prompt.
   * @returns {Record<string, unknown>} The messages and system fields.
   */
  conversation = (request: WriteRequest): Record<string, unknown> => ({
    messages: [{ content: request.prompt, role: "user" }],
    ...(typeof request.system === "string" && { system: request.system }),
  }),
  /**
   * The tool a reply chose, if it chose one.
   * @param {Reply} reply - A Messages API reply.
   * @returns {ToolCall | null} The tool's name and input, or null when the model answered in words.
   */
  chosenTool = (reply: Reply): ToolCall | null => {
    const use = reply.content.find((block) => block.type === "tool_use");
    if (!use || typeof use.name !== "string" || !isRecord(use.input)) {
      return null;
    }
    return { input: use.input, tool: use.name };
  },
  /**
   * A prompt, with the reminder to call a tool added on the second asking.
   * @param {string} prompt - The prompt as written.
   * @param {boolean} reminded - Whether this is the second asking.
   * @returns {string} The prompt to send.
   */
  withReminder = (prompt: string, reminded: boolean): string => {
    if (reminded) {
      return `${prompt}\n\n${REMINDER}`;
    }
    return prompt;
  },
  /**
   * Asks for one tool call. Not every model accepts a forced tool_choice, so the system
   * prompt asks for one tool and a reply in words gets one reminder.
   * @param {AnthropicOptions} options - The key and model.
   * @param {WriteRequest & { tools: Tool[] }} request - The prompt and the tools to choose from.
   * @param {boolean} reminded - Whether this is the second asking.
   * @returns {Promise<ToolCall>} The tool chosen and its input.
   */
  pickTool = async (options: AnthropicOptions, request: WriteRequest & { tools: Tool[] }, reminded: boolean): Promise<ToolCall> => {
    const reply = await messages(options, {
        ...conversation({ prompt: withReminder(request.prompt, reminded) }),
        system: [request.system, ONE_TOOL].filter((part) => typeof part === "string").join("\n"),
        tools: request.tools.map((tool) => ({ description: tool.description, input_schema: tool.input, name: tool.name })),
      }),
      call = chosenTool(reply),
      offered = request.tools.map((tool) => tool.name);
    if (call && offered.includes(call.tool)) {
      return call;
    }
    if (call) {
      throw new Error(`${options.model} called "${call.tool}", which isn't one of the tools offered (${offered.join(", ")}).`);
    }
    if (reminded) {
      throw new Error(`${options.model} answered in words twice instead of calling one of the tools.`);
    }
    return pickTool(options, request, true);
  },
  /**
   * One question's part of the answer tool's schema.
   * @param {Questions[string]} question - A boolean or choice question.
   * @returns {Record<string, unknown>} A JSON Schema for its answer and probability.
   */
  answerSchema = (question: Questions[string]): Record<string, unknown> => {
    const probability = { description: "How likely the answer is right, from 0 to 1.", maximum: 1, minimum: 0, type: "number" };
    if (question.type === "boolean") {
      return {
        additionalProperties: false,
        description: question.ask,
        properties: { answer: { type: "boolean" }, probability },
        required: ["answer", "probability"],
        type: "object",
      };
    }
    return {
      additionalProperties: false,
      description: [question.ask, ...Object.entries(question.options).map(([key, meaning]) => `- ${key}: ${meaning}`)].join("\n"),
      properties: { answer: { enum: Object.keys(question.options), type: "string" }, probability },
      required: ["answer", "probability"],
      type: "object",
    };
  },
  /**
   * The single tool the judge answers through: per question, an answer and a probability.
   * @param {Questions} questions - What to ask, by key.
   * @returns {Tool} The tool.
   */
  judgeTool = (questions: Questions): Tool => ({
    description: "Gives the answer to every question, each with the probability that it is right.",
    input: {
      additionalProperties: false,
      properties: Object.fromEntries(Object.entries(questions).map(([key, question]) => [key, answerSchema(question)])),
      required: Object.keys(questions),
      type: "object",
    },
    name: ANSWER_TOOL,
  }),
  /**
   * Checks one answer from the tool's input and turns it into Quentin's shape.
   * @param {string} key - The question's key.
   * @param {Questions[string]} question - What was asked.
   * @param {unknown} given - The tool input's entry for it.
   * @returns {BooleanAnswer | ChoiceAnswer<string>} The answer.
   */
  readAnswer = (key: string, question: Questions[string], given: unknown): BooleanAnswer | ChoiceAnswer<string> => {
    const { answer, probability } = fieldsOf(given);
    if (typeof probability !== "number" || probability < NO_OTHERS || probability > CERTAIN) {
      throw new Error(`The judge's answer to "${key}" has no probability between 0 and 1.`);
    }
    if (question.type === "boolean" && typeof answer === "boolean") {
      return { probability, value: answer };
    }
    if (question.type === "choice" && typeof answer === "string" && Object.hasOwn(question.options, answer)) {
      return { probabilities: spread(Object.keys(question.options), answer, probability), value: answer };
    }
    throw new Error(`The judge's answer to "${key}" isn't one it was asked for: ${JSON.stringify(answer ?? null)}.`);
  },
  /**
   * Checks the answer tool's input against the questions and maps it into Answers.
   * @param {Questions} questions - What was asked.
   * @param {Record<string, unknown>} input - What the model passed to the answer tool.
   * @returns {Answers<Asked>} An answer per question.
   */
  toAnswers = <Asked extends Questions>(questions: Asked, input: Record<string, unknown>): Answers<Asked> =>
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Each entry is built from its own question's type, which TypeScript can't follow through a map.
    Object.fromEntries(Object.entries(questions).map(([key, question]) => [key, readAnswer(key, question, input[key])])) as Answers<Asked>,
  /**
   * The judge's prompt: the state, then the questions.
   * @param {Record<string, unknown>} state - What is being judged.
   * @param {Questions} questions - What to ask.
   * @returns {string} The prompt.
   */
  judgePrompt = (state: Record<string, unknown>, questions: Questions): string =>
    [
      "The state:",
      JSON.stringify(state, null, INDENT),
      "The questions, by key:",
      ...Object.entries(questions).map(([key, question]) => `- ${key}: ${question.ask}`),
    ].join("\n"),
  /**
   * Claude as a Judge and a Writer.
   * @param {AnthropicOptions} options - The API key and the model to call.
   * @returns {Judge & Writer} The adapter.
   */
  anthropic = (options: AnthropicOptions): Judge & Writer => ({
    call: async (request) => {
      const call = await pickTool(options, request, false);
      return call;
    },
    judge: async (state, questions) => {
      const call = await pickTool(options, { prompt: judgePrompt(state, questions), system: JUDGE_SYSTEM, tools: [judgeTool(questions)] }, false);
      return toAnswers(questions, call.input);
    },
    model: options.model,
    write: async (request) => {
      const reply = await messages(options, conversation(request)),
        text = reply.content
          .filter((block) => block.type === "text")
          .map((block) => String(block.text))
          .join("");
      if (text.trim() === "") {
        throw new Error(`${options.model} wrote nothing (stop reason "${reply.stopReason}").`);
      }
      return text;
    },
  });

export { anthropic };
export type { AnthropicOptions };
