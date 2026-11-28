/**
 * Adding a customer, step by step: every action written down, with the line said as it
 * happens. A scripted scenario needs no model, so it films the same way every time.
 */
import type { ExampleApp } from "./app";
import type { Scenario } from "quentin";

/**
 * The scripted scenario.
 * @param {ExampleApp} app - Where the example app is, and how to bring it up.
 * @returns {Scenario} The scenario.
 */
const addCustomer = (app: ExampleApp): Scenario => ({
  ...app,
  goal: "Add a new customer, Alex Morgan, with their phone number, and save.",
  id: "add-customer",
  outcome: "Alex Morgan is in the customer list.",
  steps: [
    {
      do: { kind: "click", target: { name: "Add customer", role: "button" } },
      say: "To add a customer, click Add customer.",
      why: "open the form for a new customer",
    },
    {
      do: { kind: "type", target: { name: "Name", role: "textbox" }, text: "Alex Morgan" },
      say: "Type their name.",
      why: "enter their name",
    },
    {
      do: { kind: "type", target: { name: "Phone", role: "textbox" }, text: "555-0142" },
      say: "Add a phone number.",
      why: "enter their phone number",
    },
    {
      do: { kind: "click", target: { name: "Save", role: "button" } },
      say: "Save, and they're in your list.",
      why: "save the new customer",
    },
  ],
  surface: "browser",
  title: "Add a customer",
});

export { addCustomer };
