import type { Store, Surface } from "#contracts/plugins";
import { describe, expect, it, onTestFinished } from "vitest";
import { realpath, writeFile } from "node:fs/promises";
import type { Action } from "#formats/timeline";
import { browser } from "#adapters/browser";
import { createServer } from "node:http";
import { folderStore } from "#core/store";
import { looksLike } from "#adapters/frames.fixture";
import { once } from "node:events";
import { tempDir } from "#core/temp.fixture";

/*
 * A page that does what the example app doesn't: saves through a request that takes a
 * second, links to another site, and picks a photo. Each test serves its own, on two ports,
 * so the link goes to another origin.
 */

const SLOW_MS = 1000,
  page = (other: string): string => `<!doctype html><title>Watch</title><main><h1>Customers</h1>
<button onclick="fetch('/slow').then((answer) => answer.text()).then((said) => { document.querySelector('#saved').textContent = said; })">Save</button>
<p id="saved">Not saved yet</p>
<a href="${other}elsewhere">Partner site</a>
<button onclick="document.querySelector('input').click()">Choose photo</button>
<input type="file" hidden onchange="document.querySelector('#photo').textContent = 'Picked ' + this.files[0].name">
<p id="photo">No photo</p>
<button onclick="document.body.innerHTML = '<h1>New customer</h1>'; document.body.style.background = 'black'; document.body.style.color = 'white'">Add customer</button></main>`,
  /* The other site's page, or the app's. */
  bodyOf = (url: string, other: string): string => {
    if (url === "/elsewhere") {
      return "<h1>Elsewhere</h1>";
    }
    if (url === "/slow") {
      return "Saved";
    }
    return page(other);
  },
  /* The port a listening server is on. */
  portOf = (address: ReturnType<ReturnType<typeof createServer>["address"]>): number => {
    if (address === null || typeof address === "string") {
      throw new Error("The test server isn't listening on a port.");
    }
    return address.port;
  },
  /* Serves the page until the test finishes; `other` is where its link goes. */
  serve = async (other: string): Promise<string> => {
    const server = createServer((request, response) => {
        if (request.url === "/slow" || request.url === "/slow-page") {
          setTimeout(() => {
            response.end(bodyOf(request.url ?? "/", other));
          }, SLOW_MS);
          return;
        }
        response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        response.end(bodyOf(request.url ?? "/", other));
      }),
      listening = once(server, "listening");
    server.listen(0, "127.0.0.1");
    await listening;
    onTestFinished(() => {
      server.closeAllConnections();
      server.close();
    });
    return `http://127.0.0.1:${String(portOf(server.address()))}/`;
  },
  /* Does an action, settles, then reads the screen. */
  actAndRead = async (surface: Surface, store: Store, action: Action): Promise<Awaited<ReturnType<Surface["read"]>>> => {
    await surface.act(action);
    await surface.settle();
    const screen = await surface.read(store);
    return screen;
  },
  /* The page and the other site it links to, served for one test. */
  sites = async (): Promise<{ app: string; other: string }> => {
    const other = await serve("/"),
      app = await serve(other);
    return { app, other };
  },
  /* A surface opened on the page, stopped when the test finishes, and a store of its own. */
  opened = async (surface: Surface, url: string): Promise<Store> => {
    const store = folderStore(await tempDir());
    onTestFinished(async () => {
      await surface.stop(store).catch(() => null);
    });
    await surface.open(url);
    await surface.settle();
    return store;
  };

describe("browser's watch on the page", () => {
  it("waits for the request a click starts before the next read", async () => {
    expect.assertions(1);
    const { app } = await sites(),
      surface = browser(),
      store = await opened(surface, app),
      { text } = await actAndRead(surface, store, { kind: "click", target: { name: "Save", role: "button" } });
    expect(text).toContain("Saved");
  }, 60_000);

  it("stops when the page leaves the app's origin", async () => {
    expect.assertions(1);
    const { app, other } = await sites(),
      surface = browser(),
      store = await opened(surface, app);
    await expect(actAndRead(surface, store, { kind: "click", target: { name: "Partner site", role: "link" } })).rejects.toThrow(
      `The page left ${new URL(app).origin} for ${other}elsewhere. When that is expected (a sign-in), add ${new URL(other).origin} to the browser's allowedOrigins.`,
    );
  }, 60_000);

  it("goes to an allowed origin, and says where with its host", async () => {
    expect.assertions(1);
    const { app, other } = await sites(),
      surface = browser({ allowedOrigins: [other] }),
      store = await opened(surface, app),
      { where } = await actAndRead(surface, store, { kind: "click", target: { name: "Partner site", role: "link" } });
    expect(where).toBe(`${new URL(other).host}/elsewhere`);
  }, 60_000);
});

describe("browser's clock", () => {
  it("times actions on the footage's clock, from the moment the page exists, before it loads", async () => {
    expect.assertions(2);
    const { app } = await sites(),
      surface = browser(),
      store = await opened(surface, `${app}slow-page`),
      list = await surface.read(store),
      before = surface.now(),
      form = await actAndRead(surface, store, { kind: "click", target: { name: "Add customer", role: "button" } }),
      after = surface.now(),
      footage = store.path(await surface.stop(store)),
      shots = { first: store.path(list.screenshot), second: store.path(form.screenshot) };
    // The page took a second to load: a clock started after it would put both moments a second early.
    await expect(looksLike(footage, before, shots)).resolves.toBe("first");
    await expect(looksLike(footage, after, shots)).resolves.toBe("second");
  }, 60_000);
});

describe("browser's uploads", () => {
  it("uploads a file from the uploads folder, and nothing from outside it", async () => {
    expect.assertions(3);
    const { app } = await sites(),
      uploads = await realpath(await tempDir()),
      surface = browser({ uploads }),
      store = await opened(surface, app),
      choose = { name: "Choose photo", role: "button" };
    await writeFile(`${uploads}/van.png`, "png");
    await expect(surface.act({ file: "/etc/hosts", kind: "upload", target: choose })).rejects.toThrow(`"/etc/hosts" isn't a file in the uploads folder (${uploads})`);
    await expect(actAndRead(surface, store, { file: "van.png", kind: "upload", target: choose })).resolves.toHaveProperty("text", expect.stringContaining("Picked van.png"));
    expect(browser().actions).not.toContain("upload");
  }, 60_000);
});
