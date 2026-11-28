import type { Decision, Turn } from "#contracts/plugins";
import { control, fakeDirector, fakeJudge, fakeSurface, fakeWriter } from "#core/run-fixture";
import { describe, expect, it } from "vitest";
import { filledFor, hidden, hiddenScreen, secretsOf } from "#core/secrets";
import { recordWith, scenario } from "#core/record.fixture";
import type { Action } from "#formats/timeline";
import type { FakeSurface } from "#core/run-fixture";
import { replayDirector } from "#core/directors";
import { trace } from "#core/middleware";
import { writerDirector } from "#core/writer-director";

const PASSWORD: Action = { kind: "type", target: { name: "Password", role: "textbox" }, text: "{{password}}" },
  SIGNING_IN = { ...scenario, secrets: ["password"], values: { password: "hunter2" } },
  SIGN_IN: Decision = { action: PASSWORD, by: { kind: "writer", model: "fake-writer" }, kind: "act", why: "sign in" },
  /**
   * A sign-in screen that shows the password, as a careless app might.
   * @param {string} password - The password it shows.
   * @returns {FakeSurface} The surface.
   */
  signInPage = (password = "hunter2"): FakeSurface => fakeSurface({ shows: () => ({ controls: [control("textbox", "Password"), control("text", `Signed in with ${password}`, 1)], where: "/sign-in" }) }),
  /**
   * Types the password value it is offered on the first turn, then says done.
   * @param {Turn} turn - The turn.
   * @param {number} index - How many turns came before.
   * @returns {Decision} The decision.
   */
  typingOffered = (turn: Turn, index: number): Decision => [{ ...SIGN_IN, action: { ...PASSWORD, text: turn.values.password ?? "" } }][index] ?? { evidence: "Signed in", kind: "done" };

describe("secrets: what holds them", () => {
  it("hides the longest secret first, ignores names with no value, and fills them back", { timeout: 1000 }, () => {
    expect.assertions(2);
    const secrets = secretsOf(["pin", "password", "token"], { password: "hunter2-1234", pin: "1234", token: "" });
    expect([secrets, hidden("hunter2-1234 then 1234", secrets)]).toStrictEqual([
      [
        ["password", "hunter2-1234"],
        ["pin", "1234"],
      ],
      "{{password}} then {{pin}}",
    ]);
    expect(filledFor(PASSWORD, secrets)).toStrictEqual({ ...PASSWORD, text: "hunter2-1234" });
  });

  it("fills a secret into the control a wait is for", { timeout: 1000 }, () => {
    expect.assertions(1);
    const secrets = secretsOf(["account"], { account: "ACME-77" });
    expect(filledFor({ kind: "wait", ms: 9000, until: { name: "Signed in to {{account}}", role: "link" } }, secrets)).toStrictEqual({
      kind: "wait",
      ms: 9000,
      until: { name: "Signed in to ACME-77", role: "link" },
    });
  });

  it("hides a secret in a screen's text, its controls and its focus", { timeout: 1000 }, () => {
    expect.assertions(1);
    const secrets = secretsOf(["card"], { card: "4242" }),
      screen = { controls: [control("text", "Card 4242")], focused: { name: "Card 4242", role: "text" }, screenshot: { path: "s.png", sha256: "0" }, text: "- text \"Card 4242\"", where: "/cards/4242" };
    expect(hiddenScreen(screen, secrets)).toStrictEqual({
      controls: [control("text", "Card {{card}}")],
      focused: { name: "Card {{card}}", role: "text" },
      screenshot: screen.screenshot,
      text: "- text \"Card {{card}}\"",
      where: "/cards/{{card}}",
    });
  });
});

describe("secrets: a recorded run", () => {
  it("offers the director {{password}}, types the real value, and keeps it out of the timeline, the log and later turns", { timeout: 5000 }, async () => {
    expect.hasAssertions();
    const fake = fakeSurface({ fails: () => "hunter2 was refused", shows: () => ({ controls: [control("textbox", "Password")], where: "/sign-in" }) }),
      logged: string[] = [],
      turns: Turn[] = [],
      timeline = await recordWith({ director: fakeDirector(typingOffered, turns), scenario: SIGNING_IN }, fake, logged);
    expect([turns[0]?.values, fake.calls.includes("act")]).toStrictEqual([{ password: "{{password}}" }, true]);
    expect(JSON.stringify([timeline, logged, turns])).not.toContain("hunter2");
    expect(timeline.events[1]).toMatchObject({ action: PASSWORD, error: "{{password}} was refused" });
    expect(logged).toContain('Couldn\'t type "{{password}}" into textbox "Password": {{password}} was refused');
  });

  it("types the real value, and hides one a scripted step spells out, from the surface back to the trace", { timeout: 5000 }, async () => {
    expect.assertions(2);
    const fake = signInPage(),
      step = { do: { ...PASSWORD, text: "hunter2" }, why: "sign in with hunter2" },
      traced: string[] = [],
      timeline = await recordWith({ middleware: [trace((line) => {
        traced.push(line);
      })], scenario: { ...SIGNING_IN, steps: [step] } }, fake);
    expect(fake.performed).toStrictEqual([{ ...PASSWORD, text: "hunter2" }]);
    expect(JSON.stringify([timeline, traced])).not.toContain("hunter2");
  });

  it("traces a failure without the value the surface's error quotes", { timeout: 5000 }, async () => {
    expect.assertions(2);
    const fake = fakeSurface({ fails: (action) => `could not type ${JSON.stringify(action)}`, shows: () => ({ controls: [control("textbox", "Password")], where: "/sign-in" }) }),
      traced: string[] = [];
    await recordWith({ director: fakeDirector(typingOffered), middleware: [trace((line) => {
        traced.push(line);
      })], scenario: SIGNING_IN }, fake);
    expect(traced).toContain('Failed: could not type {"kind":"type","target":{"name":"Password","role":"textbox"},"text":"{{password}}"}');
    expect(JSON.stringify(traced)).not.toContain("hunter2");
  });

  it("never shows the writer or the judge the value, even when the screen shows it", { timeout: 5000 }, async () => {
    expect.hasAssertions();
    const fake = signInPage(),
      requests: NonNullable<Parameters<typeof fakeWriter>[1]> = [],
      shown: NonNullable<Parameters<typeof fakeJudge>[1]> = [],
      writer = fakeWriter([{ input: { name: "Password", role: "textbox", text: "{{password}}", why: "sign in" }, tool: "type" }, { input: { evidence: "Signed in" }, tool: "done" }], requests),
      timeline = await recordWith({ director: writerDirector(writer), judge: fakeJudge(() => ({ outcome: { probability: 0.9, value: true } }), shown), scenario: SIGNING_IN }, fake);
    expect(fake.performed).toStrictEqual([{ ...PASSWORD, text: "hunter2" }]);
    expect(requests[0]?.prompt).toContain("- password: {{password}}");
    expect(JSON.stringify([requests, shown, timeline])).not.toContain("hunter2");
  });
});

describe("secrets: a replay", () => {
  it("types the value its own run has where the recorded run typed {{password}}", { timeout: 5000 }, async () => {
    expect.assertions(2);
    const recorded = await recordWith({ director: fakeDirector(typingOffered), scenario: SIGNING_IN }, signInPage()),
      fake = signInPage("s3cret-2"),
      replayed = await recordWith({ director: replayDirector(recorded), scenario: { ...SIGNING_IN, values: { password: "s3cret-2" } } }, fake);
    expect(fake.performed).toStrictEqual([{ ...PASSWORD, text: "s3cret-2" }]);
    expect(JSON.stringify([recorded, replayed])).not.toMatch(/hunter2|s3cret-2/u);
  });
});

describe("secrets: the start URL", () => {
  it("keeps a sign-in token and a secret out of the error when the surface can't open", { timeout: 5000 }, async () => {
    expect.assertions(1);
    const fake = signInPage(),
      failing = {
        ...fake,
        surface: {
          ...fake.surface,
          open: async (url: string): Promise<void> => {
            await Promise.reject(new Error(`net::ERR_FAILED navigating to "${url}"`));
          },
        },
      };
    await expect(recordWith({ scenario: { ...SIGNING_IN, start: "https://app.example/hunter2/auth?token=t0ken#next" } }, failing)).rejects.toThrow(/^net::ERR_FAILED navigating to "https:\/\/app\.example\/\{\{password\}\}\/auth"$/u);
  });
});
