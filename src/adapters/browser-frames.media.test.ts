/**
 * A checkout page whose card form is in an iframe on another origin, as a payment provider's
 * is: the page is served on localhost and the form on 127.0.0.1, so the browser treats them
 * as different sites. The page shows where its iframe is, live, so a test can check a box
 * against the real one.
 */
import type { Rect, Timeline } from "#formats/timeline";
import { describe, expect, it, onTestFinished } from "vitest";
import type { Scenario } from "#formats/scenario";
import { browser } from "#adapters/browser";
import { createServer } from "node:http";
import { noModel } from "#core/directors";
import { once } from "node:events";
import { plain } from "#presets/plain";
import { quentin } from "#core/quentin";
import { tempDir } from "#core/temp.fixture";

/** Where the card form sits in the checkout page. */
type Layout = "below the fold" | "fixed";

/** The checkout page while it is served. */
interface Checkout {
  close: () => Promise<void>;
  /** The page's address, on localhost. */
  url: string;
}

type Server = ReturnType<typeof createServer>;

/** What recording the scenario showed, as plain facts. */
interface Filmed {
  /** The card form's box as the checkout page reported it on the last screen. */
  box: Rect;
  /** Each action: whether it worked, and the box it recorded (an empty one for a wait). */
  done: { error: string; ok: boolean; rect: Rect }[];
  /** The last screen's text. */
  text: string;
  timeline: Timeline;
}

const ANY_FREE_PORT = 0,
  HOST = "127.0.0.1",
  OK = 200,
  CARD_FORM = `<!doctype html><title>Card</title>
<label>Card number <input id="card" autocomplete="off"></label>
<button id="pay" onclick="document.querySelector('#status').textContent = 'Paid ' + document.querySelector('#card').value.length + ' digits, code ' + document.querySelector('iframe').contentDocument.querySelector('#code').value.length; this.textContent = 'Paid'">Pay</button>
<iframe title="Security" srcdoc="<label>Security code <input id='code' autocomplete='off'></label>" width="300" height="60"></iframe>
<p id="status">Waiting</p>`,
  /* Frames of no size, as a payment provider leaves (controllers, a captcha), each with a Pay button the real one must win over. */
  HIDDEN_FRAMES = `<iframe title="Controller" srcdoc="<button>Pay</button>" style="width: 0; height: 0; border: 0"></iframe>
<iframe title="Captcha" srcdoc="<button>Pay</button>" style="display: none"></iframe>`,
  /* A fixed form is in view at once; the other starts below the viewport's bottom edge. */
  PLACEMENT: Record<Layout, { frame: string; spacer: string }> = {
    "below the fold": { frame: "margin-left: 40px", spacer: '<div style="height: 1400px"></div>' },
    fixed: { frame: "position: fixed; left: 200px; top: 120px", spacer: "" },
  },
  /**
   * The checkout page: a button of its own, the card form in an iframe, and the iframe's box
   * written out in a paragraph.
   * @param {string} card - The card form's address.
   * @param {Layout} layout - Where the form sits.
   * @returns {string} The page.
   */
  checkoutPage = (card: string, layout: Layout): string => `<!doctype html><title>Checkout</title>
<h1>Checkout</h1>
<button>Back to cart</button>
${HIDDEN_FRAMES}
${PLACEMENT[layout].spacer}
<iframe title="Payment" src="${card}" width="500" height="200" style="${PLACEMENT[layout].frame}"></iframe>
<p id="box"></p>
<script>
  const report = () => {
    const { left, top, width, height } = document.querySelector('iframe[title=Payment]').getBoundingClientRect();
    document.querySelector('#box').textContent = ['box', left, top, width, height].map((part) => (typeof part === 'number' ? Math.round(part) : part)).join(' ');
  };
  setInterval(report, 50);
  report();
</script>`,
  /**
   * Serves a page on a free local port.
   * @param {string} page - The page's HTML.
   * @returns {Promise<Server>} The server, listening.
   */
  serve = async (page: string): Promise<Server> => {
    const server = createServer((_request, response) => {
        response.writeHead(OK, { "content-type": "text/html; charset=utf-8" });
        response.end(page);
      }),
      listening = once(server, "listening");
    server.listen(ANY_FREE_PORT, HOST);
    await listening;
    return server;
  },
  /**
   * The port a listening server is on.
   * @param {Server} server - The server.
   * @returns {number} The port.
   */
  portOf = (server: Server): number => {
    const address = server.address();
    if (address === null || typeof address === "string") {
      throw new Error("The fixture server is not listening on a port.");
    }
    return address.port;
  },
  /**
   * Stops serving, without waiting for the browser's idle connections to time out.
   * @param {Server} server - The server.
   * @returns {Promise<void>} Resolves once closed.
   */
  stop = async (server: Server): Promise<void> => {
    const closed = once(server, "close");
    server.close();
    server.closeAllConnections();
    await closed;
  },
  /**
   * Serves the checkout page and, on another origin, the card form it embeds.
   * @param {Layout} layout - Where the card form sits in the page.
   * @returns {Promise<Checkout>} The page's address, and a way to stop serving.
   */
  serveCheckout = async (layout: Layout): Promise<Checkout> => {
    const card = await serve(CARD_FORM),
      cardPort = portOf(card),
      checkout = await serve(checkoutPage(`http://${HOST}:${String(cardPort)}/`, layout));
    return {
      close: async () => {
        await Promise.all([stop(checkout), stop(card)]);
      },
      url: `http://localhost:${String(portOf(checkout))}/`,
    };
  },
  CARD = "4242424242424242",
  CODE = "123",
  NO_BOX: Rect = { height: 0, left: 0, top: 0, width: 0 },
  VIEWPORT = { height: 900, width: 1440 },
  ON_SCREEN: Rect = { height: 900, left: 0, top: 0, width: 1440 },
  /**
   * The scenario: point at the page's own button, type a card number (a secret) into the
   * iframe's field and a code into the frame inside it, press the iframe's Pay by a pattern,
   * wait for its Paid and point at it.
   * @param {string} start - The checkout page's address.
   * @returns {Scenario} The scenario.
   */
  scenario = (start: string): Scenario => ({
    goal: "Pay with a card",
    id: "pay",
    outcome: "The card is paid",
    secrets: ["card"],
    start,
    steps: [
      { do: { kind: "point", target: { name: "Back to cart", role: "button" } }, why: "show the page's own button" },
      { do: { kind: "type", target: { name: "Card number", role: "textbox" }, text: "{{card}}" }, why: "enter the card number" },
      { do: { kind: "type", target: { name: "Security code", role: "textbox" }, text: CODE }, why: "enter the code, in a frame inside the frame" },
      { do: { kind: "click", target: { name: /^Pay/u, role: "button" } }, why: "pay" },
      { do: { kind: "wait", ms: 3000, until: { name: "Paid", role: "button" } }, why: "wait for the answer" },
      { do: { kind: "point", target: { name: "Paid", role: "button" } }, why: "show it is paid" },
    ],
    surface: "browser",
    title: "Pay with a card",
    values: { card: CARD },
  }),
  /**
   * The box the checkout page wrote on a screen.
   * @param {string} text - The screen's text.
   * @returns {Rect} The iframe's box.
   */
  boxIn = (text: string): Rect => {
    const found = /box (?<left>\d+) (?<top>\d+) (?<width>\d+) (?<height>\d+)/u.exec(text)?.groups ?? {};
    return { height: Number(found.height), left: Number(found.left), top: Number(found.top), width: Number(found.width) };
  },
  /**
   * The checkout page, served for one test and stopped when it finishes.
   * @param {Layout} layout - Where the card form sits in the page.
   * @returns {Promise<string>} The page's address.
   */
  served = async (layout: Layout): Promise<string> => {
    const checkout = await serveCheckout(layout);
    onTestFinished(async () => {
      await checkout.close();
    });
    return checkout.url;
  },
  /**
   * Records the scenario against a checkout page and gathers what it recorded.
   * @param {Layout} layout - Where the card form sits in the page.
   * @returns {Promise<Filmed>} The facts.
   */
  film = async (layout: Layout): Promise<Filmed> => {
    const timeline = await quentin({
        brand: { name: "Acme" },
        dir: await tempDir(),
        director: noModel(),
        preset: plain(),
        renderers: [],
        scenarios: [scenario(await served(layout))],
        surfaces: { browser: () => browser({ viewport: VIEWPORT }) },
      }).record("pay"),
      text = Object.values(timeline.screens).at(-1)?.text ?? "";
    return {
      box: boxIn(text),
      done: timeline.events.flatMap((event) => {
        if (event.kind !== "action") {
          return [];
        }
        return [{ error: event.error ?? "", ok: event.ok, rect: event.rect ?? NO_BOX }];
      }),
      text,
      timeline,
    };
  },
  /**
   * Whether a box lies wholly inside another.
   * @param {Rect} inner - The box that should be inside.
   * @param {Rect} outer - The box that should hold it.
   * @returns {boolean} True when it does.
   */
  inside = (inner: Rect, outer: Rect): boolean =>
    inner.width > 0 &&
    inner.left >= outer.left &&
    inner.top >= outer.top &&
    inner.left + inner.width <= outer.left + outer.width &&
    inner.top + inner.height <= outer.top + outer.height;

describe("controls in a cross-origin iframe", () => {
  it.each<Layout>(["fixed", "below the fold"])("acts inside an iframe that is %s, and records boxes in the page's own pixels", { timeout: 120_000 }, async (layout) => {
    expect.assertions(2);
    const filmed = await film(layout);
    expect(filmed.done.map(({ error, ok }) => ({ error, ok }))).toStrictEqual(Array.from({ length: 6 }, () => ({ error: "", ok: true })));
    /* The iframe is on screen; then only the page's own button and the wait, which reaches for nothing, are outside it. */
    expect([inside(filmed.box, ON_SCREEN), ...filmed.done.map(({ rect }) => inside(rect, filmed.box))]).toStrictEqual([true, false, true, true, true, false, true]);
  });

  it("reaches the real controls past hidden frames, and one frame inside another", { timeout: 120_000 }, async () => {
    expect.assertions(2);
    const filmed = await film("fixed");
    expect(filmed.text).toContain(`Paid ${String(CARD.length)} digits, code ${String(CODE.length)}`);
    expect(["- frame \"http://127.0.0.1:", '- frame "about:srcdoc":'].map((block) => filmed.text.includes(block))).toStrictEqual([true, true]);
  });

  it("keeps the card number out of the timeline, though the iframe received it", { timeout: 120_000 }, async () => {
    expect.assertions(2);
    const { timeline } = await film("fixed"),
      saved = JSON.stringify(timeline);
    expect(saved).not.toContain(CARD);
    expect(saved).toContain("{{card}}");
  });
});
