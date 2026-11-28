import { describe, expect, it } from "vitest";
import { serveExample } from "./serve";

/**
 * Serves the example for one test, and stops serving whatever the test does.
 * @param {(url: string) => Promise<void>} work - The test, given the app's url.
 * @returns {Promise<void>} Resolves once the test is done and the server closed.
 */
const withServer = async (work: (url: string) => Promise<void>): Promise<void> => {
  const served = await serveExample();
  try {
    await work(served.url);
  } finally {
    await served.close();
  }
};

describe(serveExample, () => {
  it("serves the app's page, script and styles with their types", { timeout: 5000 }, async () => {
    expect.hasAssertions();
    await withServer(async (url) => {
      const [page, script, styles] = await Promise.all([fetch(url), fetch(new URL("app.js", url)), fetch(new URL("app.css", url))]);
      expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/u);
      await expect(page.text()).resolves.toContain("<h1>Customers</h1>");
      expect(page.headers.get("cache-control")).toBe("no-store");
      expect(script.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
      expect(styles.headers.get("content-type")).toBe("text/css; charset=utf-8");
    });
  });

  it("ignores the query, so ?reset=1 reaches the page", { timeout: 5000 }, async () => {
    expect.assertions(2);
    await withServer(async (url) => {
      const response = await fetch(new URL("?reset=1", url));
      expect(response.status).toBe(200);
      await expect(response.text()).resolves.toContain('<script type="module" src="app.js"></script>');
    });
  });

  it("answers HEAD with the headers alone", { timeout: 5000 }, async () => {
    expect.hasAssertions();
    await withServer(async (url) => {
      const response = await fetch(new URL("app.js", url), { method: "HEAD" });
      expect(response.status).toBe(200);
      expect(Number(response.headers.get("content-length"))).toBeGreaterThan(0);
      await expect(response.text()).resolves.toBe("");
    });
  });
});

describe("serveExample's limits", () => {
  it("refuses what isn't the app: other files, folders above it, and writes", { timeout: 5000 }, async () => {
    expect.hasAssertions();
    await withServer(async (url) => {
      const [missing, above, written] = await Promise.all([
        fetch(new URL("missing.js", url)),
        fetch(new URL("%2E%2E/serve.ts", url)),
        fetch(url, { body: "{}", method: "POST" }),
      ]);
      expect(missing.status).toBe(404);
      expect(above.status).toBe(404);
      expect(written.status).toBe(405);
    });
  });

  it("stops answering once closed", { timeout: 5000 }, async () => {
    expect.assertions(1);
    const served = await serveExample();
    await served.close();
    await expect(fetch(served.url)).rejects.toThrow("fetch failed");
  });
});
