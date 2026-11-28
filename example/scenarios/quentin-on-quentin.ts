/**
 * Quentin films its own GitHub repository: from the front page to the scenario that films
 * the example app, saying how the film itself was made. It is the film in the README.
 */
import type { Scenario } from "quentin";

const OPEN_MS = 1500,
  END_MS = 1200,
  /* Far enough down the scenario file to show its steps. */
  STEPS_PX = 420,
  /**
   * A link in GitHub's file list, by the name GitHub gives it.
   * @param {string} name - The link's accessible name, such as "example, (Directory)".
   * @returns {{ name: string; role: string }} The target.
   */
  link = (name: string): { name: string; role: string } => ({ name, role: "link" }),
  quentinOnQuentin: Scenario = {
    goal: "Show what Quentin is, then open the example scenario that films a task.",
    id: "quentin-on-quentin",
    outcome: "The example scenario file is open.",
    start: "https://github.com/timmywheels/quentin",
    steps: [
      {
        do: { kind: "wait", ms: OPEN_MS },
        say: "This is Quentin. It films a task in your app and turns it into a narrated video.",
        why: "show the repository",
      },
      {
        do: { kind: "click", target: link("example, (Directory)") },
        say: "Here's a small example app, and the scenario that films it.",
        why: "open the example",
      },
      {
        do: { kind: "click", target: link("scenarios, (Directory)") },
        say: "A scenario is the task, written down.",
        why: "open the scenarios",
      },
      {
        do: { kind: "click", target: link("add-customer.ts, (File)") },
        say: "Each step names what to click or type, and the line said as it happens.",
        why: "open the scripted scenario",
      },
      {
        do: { kind: "scroll", pixels: STEPS_PX },
        say: "Quentin runs the steps in a real browser, and keeps what happened as data.",
        why: "read the steps",
      },
      {
        do: { kind: "wait", ms: END_MS },
        say: "Then it adds the voice, the captions and the clicks. This video was made the same way.",
        why: "end on the steps",
      },
    ],
    surface: "browser",
    title: "Quentin, filmed by Quentin",
  };

export { quentinOnQuentin };
