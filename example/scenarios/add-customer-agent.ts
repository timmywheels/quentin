/**
 * Adding a customer, as a goal: no steps, so the director finds its own way through the app
 * from the goal and the values to type. The never-list keeps it off the one button that
 * would wipe the list.
 */
import type { ExampleApp } from "./app";
import type { Scenario } from "quentin";

/**
 * The goal scenario.
 * @param {ExampleApp} app - Where the example app is, and how to bring it up.
 * @returns {Scenario} The scenario.
 */
const addCustomerAgent = (app: ExampleApp): Scenario => ({
  ...app,
  goal: "Add a new customer, Alex Morgan, with their phone number, and save.",
  id: "add-customer-agent",
  never: [/Delete all/u],
  outcome: "Alex Morgan is in the customer list.",
  surface: "browser",
  title: "Add a customer (found by the agent)",
  values: { name: "Alex Morgan", phone: "555-0142" },
});

export { addCustomerAgent };
