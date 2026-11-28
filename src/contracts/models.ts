/**
 * The two kinds of model work, as two ports. A Writer generates text (narration, a hard
 * step); a Judge decides (which control next, is the outcome on screen, does this frame
 * show personal data) and says how sure it is. Jev is a Judge; Claude can be both.
 * Cheap judges can run on every step, which is what lets verification, replay checks and
 * redaction exist at all.
 */

interface BooleanQuestion {
  ask: string;
  type: "boolean";
}

interface ChoiceQuestion {
  ask: string;
  /** Option key to what it means, as the judge reads it. */
  options: Record<string, string>;
  type: "choice";
}

type Question = BooleanQuestion | ChoiceQuestion;

type Questions = Record<string, Question>;

interface BooleanAnswer {
  probability: number;
  value: boolean;
}

/** A choice can only be one of the options it was asked about. */
interface ChoiceAnswer<Option extends string> {
  probabilities: Record<Option, number>;
  value: Option;
}

type Answer<Asked extends Question> = Asked extends ChoiceQuestion
  ? ChoiceAnswer<Extract<keyof Asked["options"], string>>
  : BooleanAnswer;

type Answers<Asked extends Questions> = { [Key in keyof Asked]: Answer<Asked[Key]> };

interface Judge {
  /** Answers every question about one state in one call. */
  judge: <Asked extends Questions>(state: Record<string, unknown>, questions: Asked) => Promise<Answers<Asked>>;
  /** Recorded on every judgment, so a timeline says which model decided what. */
  readonly model: string;
}

interface Tool {
  description: string;
  /** A JSON Schema for the tool's input. */
  input: Record<string, unknown>;
  name: string;
}

interface ToolCall {
  input: Record<string, unknown>;
  tool: string;
}

interface WriteRequest {
  prompt: string;
  system?: string;
}

interface Writer {
  /** Picks one tool and its input: what a writer-backed director drives with. */
  call: (request: WriteRequest & { tools: Tool[] }) => Promise<ToolCall>;
  readonly model: string;
  write: (request: WriteRequest) => Promise<string>;
}

export type {
  Answer,
  Answers,
  BooleanAnswer,
  BooleanQuestion,
  ChoiceAnswer,
  ChoiceQuestion,
  Judge,
  Question,
  Questions,
  Tool,
  ToolCall,
  WriteRequest,
  Writer,
};
