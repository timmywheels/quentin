/**
 * The Scenario: what a person writes. A goal for an agent, a list of steps, or both:
 * scripted steps where the path is fixed, and an agent segment ("now send the report")
 * where it should find its own way. Lines written here go into the script locked, so a
 * writer only drafts the lines nobody wrote.
 */
import type { Action, Target } from "#formats/timeline";

/**
 * A control named by a pattern, for a name that carries a count or words a model wrote
 * ("Export 24 rows"). The step acts on the `nth` control of that role whose name
 * matches (counting from 0), and the timeline records the name the screen gave it then.
 */
interface Matching {
  name: RegExp;
  nth?: number;
  role: string;
}

/** An action whose target may also be a pattern. */
type Patterned<Each> = Each extends { target: Target } ? Omit<Each, "target"> & { target: Matching | Target } : Each;

/** An action as a scripted step writes it: any target may be a pattern. */
type StepAction = Patterned<Action>;

/** Do exactly this. `say` is the line spoken as it happens. */
interface ScriptedStep {
  do: StepAction;
  say?: string;
  why: string;
}

/** Let the director find the way to this outcome. */
interface GoalStep {
  goal: string;
  outcome: string;
}

type ScenarioStep = GoalStep | ScriptedStep;

/** Ids and names `before` made, merged into the values the scenario types. */
type Made = Record<string, string>;

interface Scenario {
  /** Puts the app back afterwards, whether or not the run reached its outcome. */
  after?: () => Promise<void>;
  /** Puts the app in the state the film starts from. */
  before?: () => Promise<Made>;
  /** The whole story in plain words; what the narration and the outcome check read. */
  goal: string;
  /** Stable name: the timeline's id and the films' names. */
  id: string;
  /** Controls never to touch, matched against a control's name. */
  never?: RegExp[];
  outcome: string;
  /** Where the surface opens, given what `before` made. */
  start: string | ((made: Made) => string);
  /** Absent: one goal step for the whole scenario. */
  steps?: ScenarioStep[];
  /**
   * Names of values (from `values` or `before`) that are secret: a password, a card number.
   * The surface types the real value; directors, middleware, logs and the timeline only ever
   * see `{{name}}`, and a replay fills in its own run's value.
   */
  secrets?: string[];
  /** Which registered surface films it. */
  surface: string;
  title: string;
  /** Everything typed, by name. */
  values?: Record<string, string>;
}

export type { GoalStep, Made, Matching, Scenario, ScenarioStep, ScriptedStep, StepAction };
