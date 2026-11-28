import { AGENT, AGENT_PICKS, SCRIPTED, addLine, captionsRenderer, configIn, deciders, keepingSink, lastActionId, picking } from "#core/quentin.fixture";
import type { Renderer, Surface, Turn } from "#contracts/plugins";
import { control, fakeSurface } from "#core/run-fixture";
import { describe, expect, it } from "vitest";
import { readFile, readdir } from "node:fs/promises";
import type { FakeSurface } from "#core/run-fixture";
import type { Scenario } from "#formats/scenario";
import path from "node:path";
import { quentin } from "#core/quentin";
import { tempDir } from "#core/temp.fixture";

describe("quentin's record, build and check", () => {
  it("records a scenario, builds it from the saved timeline, and finds the saved files sound", async () => {
    expect.assertions(5);
    const dir = await tempDir(),
      films = quentin(configIn(dir)),
      timeline = await films.record("add-customer"),
      built = await films.build("add-customer"),
      saved: unknown = JSON.parse(await readFile(path.join(dir, "add-customer", "script.json"), "utf8"));
    expect(timeline.result).toStrictEqual({ reached: true });
    expect(built.script?.lines.map((line) => line.text)).toStrictEqual(["Start from your customer list.", "Type their name."]);
    expect(built.composition?.captions.map((caption) => caption.text)).toStrictEqual(["Start from your customer list.", "Type their name."]);
    expect(saved).toStrictEqual(structuredClone(built.script));
    await expect(films.check("add-customer")).resolves.toStrictEqual([]);
  }, 10_000);

  it("keeps a line a person added to script.json and locked when it builds again", async () => {
    expect.assertions(1);
    const dir = await tempDir(),
      films = quentin(configIn(dir)),
      timeline = await films.record("add-customer"),
      locked = { anchor: { action: lastActionId(timeline) }, locked: true, text: "Save, and Omar is in your list." };
    await films.build("add-customer");
    await addLine(path.join(dir, "add-customer", "script.json"), locked);
    await expect(films.build("add-customer").then((rebuilt) => rebuilt.script?.lines.map((line) => line.text))).resolves.toStrictEqual([
      "Start from your customer list.",
      "Type their name.",
      "Save, and Omar is in your list.",
    ]);
  }, 10_000);

  it("says what it is doing as it goes", async () => {
    expect.assertions(2);
    const dir = await tempDir(),
      lines: string[] = [],
      films = quentin(configIn(dir), {
        log: (line) => {
          lines.push(line);
        },
      });
    await films.record("add-customer");
    expect(lines.at(0)).toBe('Recording "add-customer" from /customers');
    expect(lines.at(-1)).toBe('Recorded "add-customer": 3 actions, reached the outcome.');
  }, 10_000);
});

describe("quentin's render, publish and replay", () => {
  it("renders with the renderer for each format and publishes the latest renders from the project's store", async () => {
    expect.assertions(3);
    const dir = await tempDir(),
      sent: Parameters<typeof keepingSink>[0] = [],
      films = quentin(configIn(dir, { formats: ["txt"], renderers: [captionsRenderer()], sinks: { team: keepingSink(sent) } })),
      outputs = await films.film("add-customer");
    expect(outputs.map(({ asset, format }) => [asset.path, format])).toStrictEqual([[path.join("renders", "add-customer.txt"), "txt"]]);
    await expect(films.publish("add-customer", "team")).resolves.toStrictEqual({ url: "https://films.example/add-customer" });
    expect(sent).toStrictEqual([{ about: { timeline: "add-customer", title: "Add a customer" }, outputs, texts: ["Start from your customer list.\nType their name."] }]);
  }, 10_000);

  it("drives a run again from its saved timeline without asking the director", async () => {
    expect.assertions(3);
    const dir = await tempDir(),
      asked: Turn[] = [],
      recorded = await quentin(configIn(dir, { director: picking(AGENT_PICKS) })).record("add-customer-agent"),
      replayed = await quentin(configIn(dir, { director: picking([], asked) })).replay("add-customer-agent");
    expect(deciders(recorded)).toStrictEqual(["judge", "judge"]);
    expect(deciders(replayed)).toStrictEqual(["replay", "replay"]);
    expect(asked).toStrictEqual([]);
  }, 10_000);
});

describe("quentin's errors", () => {
  it("names the scenarios the config has when an id is unknown", async () => {
    expect.assertions(1);
    const films = quentin(configIn(await tempDir()));
    await expect(films.record("add-custmer")).rejects.toThrow('There\'s no scenario "add-custmer": the config has add-customer, add-customer-agent.');
  }, 5000);

  it("says to record first when there is no timeline", async () => {
    expect.assertions(2);
    const films = quentin(configIn(await tempDir()));
    await expect(films.build("add-customer")).rejects.toThrow('"add-customer" hasn\'t been recorded yet: run quentin record add-customer first.');
    await expect(films.check("add-customer")).rejects.toThrow('"add-customer" hasn\'t been recorded yet: run quentin record add-customer first.');
  }, 5000);

  it("says to build first when there is no composition to render", async () => {
    expect.assertions(1);
    const films = quentin(configIn(await tempDir(), { renderers: [captionsRenderer()] }));
    await films.record("add-customer");
    await expect(films.render("add-customer", ["txt"])).rejects.toThrow('"add-customer" hasn\'t been built yet: run quentin build add-customer first.');
  }, 10_000);

  it("refuses a format no renderer makes before rendering anything", async () => {
    expect.assertions(1);
    const films = quentin(configIn(await tempDir()));
    await expect(films.render("add-customer", ["gif"])).rejects.toThrow('Nothing in renderers makes "gif": add a renderer that does, or leave gif out of formats.');
  }, 5000);

  it("names the sinks the config has, and says to render before publishing", async () => {
    expect.assertions(3);
    const films = quentin(configIn(await tempDir(), { sinks: { team: keepingSink([]) } })),
      sinkless = quentin(configIn(await tempDir()));
    await expect(films.publish("add-customer", "slack")).rejects.toThrow('There\'s no sink "slack": the config has team.');
    await expect(films.publish("add-customer", "team")).rejects.toThrow('"add-customer" has nothing rendered yet: run quentin render add-customer first.');
    await expect(sinkless.publish("add-customer", "team")).rejects.toThrow('There\'s no sink "team": the config has no sinks yet: add one under sinks.');
  }, 5000);

  it("makes no film of a run that didn't reach its outcome, and keeps its timeline", async () => {
    expect.assertions(2);
    const films = quentin(configIn(await tempDir()));
    await expect(films.film("add-customer-agent")).rejects.toThrow('"add-customer-agent" didn\'t reach its outcome, so there\'s no film: No model in this test.');
    await expect(films.check("add-customer-agent")).resolves.toStrictEqual([]);
  }, 10_000);

  it("names a surface a scenario uses that the config doesn't have", async () => {
    expect.assertions(1);
    const films = quentin(configIn(await tempDir(), { surfaces: {} }));
    await expect(films.record("add-customer")).rejects.toThrow('Scenario "add-customer" films on "fake", which isn\'t in surfaces: add it there.');
  }, 5000);
});

const RENAMED = { fake: (): Surface => fakeSurface({ shows: () => ({ controls: [control("button", "New customer")], where: "/customers" }) }).surface },
  /* The scripted scenario with its last step changed from clicking Save to pressing Enter. */
  CHANGED = { ...SCRIPTED, steps: [...(SCRIPTED.steps?.slice(0, 2) ?? []), { do: { kind: "scroll", pixels: 300 } as const, why: "look further down" }] },
  PASSWORD = { kind: "type", target: { name: "Password", role: "textbox" }, text: "{{password}}" } as const,
  /* Each run's before() makes a new password: the recording's, then the replay's. */
  passwords = ["hunter2", "s3cret-2"],
  SIGN_IN: Scenario = {
    ...AGENT,
    before: async () => ({ password: (await Promise.resolve(passwords.shift())) ?? "" }),
    id: "sign-in",
    secrets: ["password"],
  },
  /**
   * A config whose fake surfaces show a sign-in form, keeping each one it makes.
   * @param {string} dir - Where its projects live.
   * @param {FakeSurface[]} made - Where each surface goes.
   * @returns {ReturnType<typeof configIn>} The config.
   */
  signInConfig = (dir: string, made: FakeSurface[]): ReturnType<typeof configIn> =>
    configIn(dir, {
      director: picking([{ action: PASSWORD, by: { kind: "judge", model: "fake" }, kind: "act", why: "sign in" }, { evidence: "Signed in.", kind: "done" }]),
      scenarios: [SIGN_IN],
      surfaces: {
        fake: (): Surface => {
          const fake = fakeSurface({ shows: () => ({ controls: [control("textbox", "Password")], where: "/sign-in" }) });
          made.push(fake);
          return fake.surface;
        },
      },
    });

describe("quentin's render names", () => {
  it("refuses a render stored where publish wouldn't find it", async () => {
    expect.assertions(1);
    const stray: Renderer = {
        formats: ["txt"],
        render: async (_built, _format, store) => {
          const asset = await store.put("elsewhere/add-customer.txt", new TextEncoder().encode("x"));
          return asset;
        },
      },
      films = quentin(configIn(await tempDir(), { renderers: [stray] }));
    await films.record("add-customer");
    await films.build("add-customer");
    await expect(films.render("add-customer", ["txt"])).rejects.toThrow(
      "The txt renderer stored elsewhere/add-customer.txt, but publish only finds renders/add-customer.txt: store the render under renderName(id, format) from quentin/plugin.",
    );
  }, 10_000);
});

describe("quentin's brand and renders", () => {
  it("names a brand file that isn't there when a build starts", async () => {
    expect.assertions(1);
    const dir = await tempDir(),
      logo = path.join(dir, "look", "logo.png"),
      films = quentin(configIn(dir, { brand: { logo, name: "Acme" } }));
    await films.record("add-customer");
    await expect(films.build("add-customer")).rejects.toThrow(`There's no file at ${logo}, which brand.logo names: from the CLI, it is relative to the config file.`);
  }, 10_000);

  it("publishes only what the latest build rendered, never a format an earlier build rendered", async () => {
    expect.assertions(1);
    const sent: Parameters<typeof keepingSink>[0] = [],
      films = quentin(configIn(await tempDir(), { renderers: [{ ...captionsRenderer(), formats: ["txt", "csv"] }], sinks: { team: keepingSink(sent) } }));
    await films.record("add-customer");
    await films.build("add-customer");
    await films.render("add-customer", ["txt", "csv"]);
    await films.build("add-customer");
    await films.render("add-customer", ["txt"]);
    await films.publish("add-customer", "team");
    expect(sent.flatMap(({ outputs }) => outputs.map(({ format }) => format))).toStrictEqual(["txt"]);
  }, 10_000);
});

describe("quentin's secrets", () => {
  it("saves no secret in timeline.json, and a replay types the password its own run made", async () => {
    expect.assertions(3);
    const dir = await tempDir(),
      made: FakeSurface[] = [],
      films = quentin(signInConfig(dir, made));
    await films.record("sign-in");
    await films.replay("sign-in");
    await expect(readFile(path.join(dir, "sign-in", "timeline.json"), "utf8")).resolves.not.toContain("hunter2");
    expect(made.map((fake) => fake.performed)).toStrictEqual([[{ ...PASSWORD, text: "hunter2" }], [{ ...PASSWORD, text: "s3cret-2" }]]);
    expect(passwords).toStrictEqual([]);
  }, 10_000);
});

describe("quentin's replay when the app changed", () => {
  it("keeps the saved run when a replay gets stuck, and keeps the stuck run beside it", async () => {
    expect.assertions(5);
    const dir = await tempDir(),
      file = path.join(dir, "add-customer-agent", "timeline.json"),
      lines: string[] = [],
      recorded = await quentin(configIn(dir, { director: picking(AGENT_PICKS) })).record("add-customer-agent"),
      saved = await readFile(file, "utf8"),
      replayed = await quentin(configIn(dir, { surfaces: RENAMED }), { log: (line) => { lines.push(line); } }).replay("add-customer-agent");
    expect(deciders(recorded)).toStrictEqual(["judge", "judge"]);
    expect(replayed.result).toStrictEqual({ reached: false });
    await expect(readFile(file, "utf8")).resolves.toBe(saved);
    await expect(readdir(path.join(dir, "add-customer-agent", "replay"))).resolves.toContain("timeline.json");
    expect(lines.at(-1)).toMatch(/^Kept the saved run of "add-customer-agent": the replay didn't reach the outcome \(The app changed/u);
  }, 10_000);

  it("replaces the saved run with a replay that reaches the outcome, and clears its scratch folder", async () => {
    expect.assertions(2);
    const dir = await tempDir();
    await quentin(configIn(dir, { director: picking(AGENT_PICKS) })).record("add-customer-agent");
    await quentin(configIn(dir)).replay("add-customer-agent");
    await expect(readFile(path.join(dir, "add-customer-agent", "timeline.json"), "utf8")).resolves.not.toContain('"kind": "judge"');
    await expect(readdir(path.join(dir, "add-customer-agent"))).resolves.not.toContain("replay");
  }, 10_000);
});

describe("quentin's saved files going stale", () => {
  it("refuses to render, and check says so, when the run was recorded again since the last build", async () => {
    expect.assertions(2);
    const films = quentin(configIn(await tempDir(), { renderers: [captionsRenderer()] })),
      stale = "the timeline changed since the last build: run quentin build add-customer first.";
    await films.record("add-customer");
    await films.build("add-customer");
    await films.record("add-customer");
    await expect(films.render("add-customer", ["txt"])).rejects.toThrow(`"add-customer": ${stale}`);
    await expect(films.check("add-customer")).resolves.toStrictEqual([`composition.json: ${stale}`]);
  }, 10_000);

  it("removes the renders a build makes stale, so publish never sends one", async () => {
    expect.assertions(1);
    const films = quentin(configIn(await tempDir(), { formats: ["txt"], renderers: [captionsRenderer()], sinks: { team: keepingSink([]) } }));
    await films.film("add-customer");
    await films.build("add-customer");
    await expect(films.publish("add-customer", "team")).rejects.toThrow('"add-customer" has nothing rendered yet: run quentin render add-customer first.');
  }, 10_000);

  it("leaves out a locked line whose action does something else after recording again", async () => {
    expect.assertions(2);
    const dir = await tempDir(),
      lines: string[] = [],
      films = quentin(configIn(dir)),
      timeline = await films.record("add-customer");
    await films.build("add-customer");
    await addLine(path.join(dir, "add-customer", "script.json"), { anchor: { action: lastActionId(timeline) }, locked: true, text: "Save, and Omar is in your list." });
    await quentin(configIn(dir, { scenarios: [CHANGED] }), { log: (line) => { lines.push(line); } }).record("add-customer");
    await expect(films.build("add-customer").then((rebuilt) => rebuilt.script?.lines.map((line) => line.text))).resolves.toStrictEqual(["Start from your customer list.", "Type their name."]);
    expect(lines).toContain('Left out the locked line "Save, and Omar is in your list.": its action does something else in the new run.');
  }, 10_000);

  it("leaves out a locked line written for another action, even when the run did the same again", async () => {
    expect.assertions(1);
    const dir = await tempDir(),
      lines: string[] = [],
      films = quentin(configIn(dir), { log: (line) => { lines.push(line); } }),
      timeline = await films.record("add-customer");
    await films.build("add-customer");
    await addLine(path.join(dir, "add-customer", "script.json"), { anchor: { action: lastActionId(timeline) }, for: 'click button "Delete"', locked: true, text: "Delete him." });
    await films.record("add-customer");
    expect(lines).toContain('Left out the locked line "Delete him.": its action does something else in the new run.');
  }, 10_000);
});
