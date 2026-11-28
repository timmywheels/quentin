/**
 * A small customer list: the app Quentin's tests and README film.
 * One page, no build step, its data in localStorage. It opens with two customers;
 * "Reset" (or ?reset=1) puts them back.
 *
 * Parameter types sit on each parameter: in a JavaScript file, TypeScript reads a function's
 * JSDoc only on the first declaration of a `const` statement, and the lint checks types.
 */

/**
 * @typedef {object} Customer
 * @property {string} email - May be "".
 * @property {string} name - Who they are.
 * @property {string} phone - As typed.
 */

const KEY = "quentin-example-customers",
  /** @type {Customer[]} */
  SEED = [
    { email: "", name: "Priya K.", phone: "555-0163" },
    { email: "", name: "Omar", phone: "555-0178" },
  ],
  FIRST = 0,
  LAST = -1,
  INITIALS = 2,
  /**
   * An element the page is built with. It is always there, so a missing one is a bug in index.html.
   * @param {string} id - Its id.
   * @returns {HTMLElement} The element.
   */
  byId = (
    /** @type {string} */
    id,
  ) => {
    const found = document.querySelector(`#${id}`);
    if (!(found instanceof HTMLElement)) {
      throw new TypeError(`The page has no #${id}.`);
    }
    return found;
  },
  /**
   * The form for a new customer.
   * @returns {HTMLFormElement} The form.
   */
  form = () => {
    const found = byId("form");
    if (!(found instanceof HTMLFormElement)) {
      throw new TypeError("#form is not a form.");
    }
    return found;
  },
  /**
   * What a field on the form holds, trimmed.
   * @param {string} name - The field's name.
   * @returns {string} Its value.
   */
  valueOf = (
    /** @type {string} */
    name,
  ) => {
    const value = new FormData(form()).get(name);
    if (typeof value !== "string") {
      return "";
    }
    return value.trim();
  },
  /**
   * A customer read back from storage, if it is one.
   * @param {unknown} value - Anything.
   * @returns {Customer | null} The customer, or null.
   */
  asCustomer = (
    /** @type {unknown} */
    value,
  ) => {
    if (
      typeof value !== "object" ||
      value === null ||
      !("name" in value && "phone" in value && "email" in value) ||
      typeof value.name !== "string" ||
      typeof value.phone !== "string" ||
      typeof value.email !== "string"
    ) {
      return null;
    }
    return { email: value.email, name: value.name, phone: value.phone };
  },
  /**
   * The customers read back from storage, when every entry is one.
   * @param {unknown} value - What storage held, parsed.
   * @returns {Customer[] | null} The customers, or null when anything is off.
   */
  asCustomers = (
    /** @type {unknown} */
    value,
  ) => {
    if (!Array.isArray(value)) {
      return null;
    }
    /** @type {unknown[]} */
    const entries = value,
      customers = entries.map((entry) => asCustomer(entry)).filter((customer) => customer !== null);
    if (customers.length !== entries.length) {
      return null;
    }
    return customers;
  },
  /**
   * Saves the customers.
   * @param {Customer[]} customers - All of them.
   * @returns {void}
   */
  save = (
    /** @type {Customer[]} */
    customers,
  ) => {
    localStorage.setItem(KEY, JSON.stringify(customers));
  },
  /**
   * The saved customers. A first visit, or something unreadable in storage, starts from the
   * two customers the app ships with.
   * @returns {Customer[]} All of them.
   */
  load = () => {
    const saved = asCustomers(JSON.parse(localStorage.getItem(KEY) ?? "null"));
    if (saved) {
      return saved;
    }
    save(SEED);
    return SEED;
  },
  /**
   * Up to two initials for a name's avatar.
   * @param {string} name - A customer's name.
   * @returns {string} Their initials.
   */
  initials = (
    /** @type {string} */
    name,
  ) =>
    name
      .split(/\s+/u)
      .filter((part) => part !== "")
      .slice(FIRST, INITIALS)
      .map((part) => part.charAt(FIRST).toUpperCase())
      .join(""),
  /**
   * An element with a class and text.
   * @param {string} tag - The element's tag.
   * @param {string} className - Its class, or "".
   * @param {string} text - Its text.
   * @returns {HTMLElement} The element.
   */
  make = (
    /** @type {string} */
    tag,
    /** @type {string} */
    className,
    /** @type {string} */
    text,
  ) => {
    const made = document.createElement(tag);
    made.className = className;
    made.textContent = text;
    return made;
  },
  /**
   * The cell with the customer's avatar, name and, when there is one, email.
   * @param {Customer} customer - The customer.
   * @returns {HTMLElement} The cell.
   */
  personCell = (
    /** @type {Customer} */
    customer,
  ) => {
    const cell = make("td", "", ""),
      person = make("div", "person", ""),
      avatar = make("span", "avatar", initials(customer.name)),
      text = make("span", "", customer.name);
    avatar.setAttribute("aria-hidden", "true");
    if (customer.email !== "") {
      text.append(make("span", "email", customer.email));
    }
    person.append(avatar, text);
    cell.append(person);
    return cell;
  },
  /**
   * One customer's row.
   * @param {Customer} customer - The customer.
   * @returns {HTMLElement} The row.
   */
  row = (
    /** @type {Customer} */
    customer,
  ) => {
    const made = make("tr", "", "");
    made.append(personCell(customer), make("td", "", customer.phone));
    return made;
  },
  /**
   * Shows the list, marking the newest row when one was just added.
   * @param {boolean} added - Whether the last customer was just added.
   * @returns {void}
   */
  showList = (
    /** @type {boolean} */
    added,
  ) => {
    const customers = load(),
      rows = customers.map((customer) => row(customer)),
      newest = rows.at(LAST);
    if (added && newest) {
      newest.classList.add("added");
    }
    byId("rows").replaceChildren(...rows);
    byId("empty").hidden = customers.length > FIRST;
    byId("new").hidden = true;
    byId("list").hidden = false;
  },
  /**
   * Says what just happened, until the next thing does.
   * @param {string} message - What happened, or "" to clear it.
   * @returns {void}
   */
  say = (
    /** @type {string} */
    message,
  ) => {
    byId("status").textContent = message;
  },
  /**
   * Shows an empty form for a new customer, ready to type a name.
   * @returns {void}
   */
  showForm = () => {
    form().reset();
    byId("error").textContent = "";
    say("");
    byId("list").hidden = true;
    byId("new").hidden = false;
    byId("name").focus();
  },
  /**
   * Adds the customer the form holds, or says what is missing.
   * @param {SubmitEvent} event - The form's submit.
   * @returns {void}
   */
  add = (
    /** @type {SubmitEvent} */
    event,
  ) => {
    const customer = { email: valueOf("email"), name: valueOf("name"), phone: valueOf("phone") };
    event.preventDefault();
    if (customer.name === "") {
      byId("error").textContent = "Enter a name.";
      byId("name").focus();
      return;
    }
    save([...load(), customer]);
    showList(true);
    say("Customer added");
  },
  /**
   * Puts the two starting customers back when the address asks for it, then tidies the address.
   * @returns {void}
   */
  resetIfAsked = () => {
    if (new URLSearchParams(location.search).get("reset") === "1") {
      save(SEED);
      history.replaceState(null, "", location.pathname);
    }
  },
  /**
   * Shows the customers and wires up the buttons.
   * @returns {boolean} True once the page is ready.
   */
  start = () => {
    resetIfAsked();
    showList(false);
    byId("add").addEventListener("click", () => {
      showForm();
    });
    byId("cancel").addEventListener("click", () => {
      showList(false);
    });
    byId("delete-all").addEventListener("click", () => {
      save([]);
      showList(false);
      say("All customers deleted");
    });
    form().addEventListener("submit", (event) => {
      add(event);
    });
    return true;
  },
  started = start();

/* A module, so its names stay out of the page's globals. */
export { started };
