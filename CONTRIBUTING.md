# Contributing to Quentin

Read `DESIGN.md` first: it says what goes where. This file says how the code is
written. Every rule here is enforced by `pnpm lint` (oxlint, every rule, type-aware),
which must report zero findings.

## Checks

```bash
pnpm type-check   # TypeScript 7, strict + noUncheckedIndexedAccess + exactOptionalPropertyTypes
pnpm lint         # zero findings
pnpm test         # what CI runs: no browser, ffmpeg or simulator
pnpm test:media   # films for real: Chromium, ffmpeg, the iOS simulator
```

Lint one file while you work: `pnpm exec oxlint -c oxlint.json src/passes/cut.ts`.
Many findings fix themselves: add `--fix`.

## Files

- Folders under `src/` import each other through the package's subpath imports:
  `import { hashJson } from "#core/hash";`. Never `../` (banned), and use `#` for
  siblings too, so every import reads the same.
- File names are kebab-case. A test sits beside its source: `cut.ts`, `cut.test.ts`.
  A test that needs Chromium, ffmpeg or the simulator is `cut.media.test.ts`.
- One export block at the end of each file: `export { a, b };` and
  `export type { A, B };`. No `export` on declarations, no default exports.

## Declarations

- Object shapes are `interface`s; unions and mapped types are `type`s.
- Interface methods are function properties: `read: (store: Store) => Promise<Screen>;`.
- Functions are arrow functions assigned to a `const`.
- **One `const` statement per scope** (and one `let`): every constant in a module, or
  in a function body, is declared in a single comma-separated statement, in the order
  they are computed. Plan the function so its constants come first and its logic after.
- Names are two characters or more: `left`/`top`, not `x`/`y`; `index`, not `i`.
- No magic numbers in expressions: name them in the module's `const` statement
  (`const HALF = 2, TYPING_RATE = 2, ...`). Tests are exempt.

## Expressions

- **No ternaries.** Use an `if` with early `return`s, or a small helper.
- **No `undefined`.** Leave an optional property out (`exactOptionalPropertyTypes` is
  on), and say "nothing" with `null`. Index lookups return `T | undefined`
  (`noUncheckedIndexedAccess`), so check them: `const first = list[0]; if (!first) {...}`
  is fine because `!first` tests a value, not the word `undefined`.
- Conditions are booleans (`strict-boolean-expressions`): `if (list.length > 0)`, not
  `if (list.length)`; `if (name !== "")`, not `if (name)`. Objects may be tested with
  `if (thing)` only when the type includes `null` or `undefined`.
- Always braces: `if (done) { return; }`.
- Template literals take strings: `${String(ms)}ms`.
- Pass callbacks as arrows: `list.map((item) => render(item))`, not `list.map(render)`.
- No `continue`, `for...in`, `reduce`, `forEach` or `++`. Use `for...of`, `filter`,
  `map`, `flatMap`, `+= 1`.
- **No `await` inside a loop.** Run independent work with `Promise.all`; run steps that
  must happen in order with a recursive async helper.
- A function has at most 10 statements and 3 parameters. More than that is a sign it
  does two things; split it, or take an options object.
- No `console`. Progress goes through the `log` function a caller passes in; the CLI
  writes with `process.stdout.write`.

## Comments

- Every function carries JSDoc with a typed `@param` for each parameter and a typed
  `@returns`:

  ```ts
  /**
   * When the film first shows a moment of the footage.
   * @param {Clip[]} video - The composition's clips.
   * @param {Ms} source - A time on the footage's clock.
   * @returns {Ms | null} The time on the film's clock, or null when that moment was cut.
   */
  ```

- Comments start with a capital letter. A comment longer than one line is a block
  (`/* ... */` or `/** ... */`), since every `//` line must start with a capital.
- A comment explains a reason the code can't show, in a few lines at most.

## Imports

`sort-imports` orders import statements by how many names they bring in, then by
their first name: statements with several names (`import { a, b }`) come before
statements with one name (`import { a }`, `import a from`), and within each group the
first names are in case-sensitive alphabetical order (capitals first).

## Tests

```ts
import { describe, expect, it } from "vitest";

describe("cut", () => {
  it("drops the time the director spent thinking", async () => {
    expect.assertions(2);
    ...
  }, 5000);
});
```

- Titles are strings. Each test starts with `expect.assertions(n)` and ends with a
  numeric timeout. Compare with `toStrictEqual`. No conditionals inside a test.
- Test the real thing. A pass, a renderer's filter graph, a clock function: real
  inputs in, real output checked. Only a unit test of one pure function may use a
  hand-written fake, and only for a port (a `Surface`, a `Judge`): never `vi.mock`.
- Third-party HTTP (Anthropic, Jev, ElevenLabs, Slack) is faked with MSW at the
  network boundary, never by stubbing our own code. No test may reach a real vendor:
  that costs money and fails offline.
- Assert only on values the test created itself: temp folders from `mkdtemp`, never a shared path.
