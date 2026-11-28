import { HttpResponse, http } from "msw";
import { describe, expect, it, onTestFinished } from "vitest";
import { errorDetail, retryDelay, sendJson } from "#adapters/http";
import { setupServer } from "msw/node";

const ENDPOINT = "https://vendor.example/v1/thing",
  /* The reply planned for one request: a dropped connection once the plan runs out. */
  nthReply = (replies: Response[], index: number): Response => replies[index] ?? HttpResponse.error(),
  /* Fakes one vendor endpoint for one test. */
  serve = (respond: () => Response): void => {
    const server = setupServer(http.post(ENDPOINT, respond));
    server.listen({ onUnhandledRequest: "error" });
    onTestFinished(() => {
      server.close();
    });
  };

describe(retryDelay, () => {
  it("waits as long as the vendor asked, up to a minute", () => {
    expect.assertions(3);
    expect(retryDelay(1, "3")).toBe(3000);
    expect(retryDelay(1, "0")).toBe(0);
    expect(retryDelay(1, "3600")).toBe(60_000);
  }, 1000);

  it("doubles the wait when the vendor didn't say", () => {
    expect.assertions(3);
    expect(retryDelay(1, null)).toBe(1000);
    expect(retryDelay(3, null)).toBe(4000);
    expect(retryDelay(2, "Wed, 21 Oct 2026 07:28:00 GMT")).toBe(2000);
  }, 1000);
});

describe(errorDetail, () => {
  it("finds the vendor's own message in the usual error shapes", () => {
    expect.assertions(4);
    expect(errorDetail('{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}')).toBe("overloaded_error: Overloaded");
    expect(errorDetail('{"detail":{"status":"quota_exceeded","message":"You have 0 credits left."}}')).toBe("quota_exceeded: You have 0 credits left.");
    expect(errorDetail('{"ok":false,"error":"channel_not_found"}')).toBe("channel_not_found");
    expect(errorDetail("<html>Bad gateway</html>")).toBe("<html>Bad gateway</html>");
  }, 1000);
});

describe(sendJson, () => {
  it("tries again when the network drops a request", async () => {
    expect.assertions(2);
    const replies = [HttpResponse.error(), HttpResponse.json({ ok: true })];
    let calls = 0;
    serve(() => {
      calls += 1;
      return nthReply(replies, calls - 1);
    });
    await expect(sendJson({ init: { method: "POST" }, url: ENDPOINT, vendor: "Vendor" })).resolves.toStrictEqual({ ok: true });
    expect(calls).toBe(2);
  }, 5000);

  it("says which vendor couldn't be reached once every attempt has failed", async () => {
    expect.assertions(2);
    let calls = 0;
    serve(() => {
      calls += 1;
      return HttpResponse.error();
    });
    // Four attempts, a second, two and four apart.
    await expect(sendJson({ init: { method: "POST" }, url: ENDPOINT, vendor: "Vendor" })).rejects.toThrow(
      "Couldn't reach Vendor at vendor.example: TypeError: Failed to fetch",
    );
    expect(calls).toBe(4);
  }, 15_000);

  it("says when a vendor answers with something other than JSON", async () => {
    expect.assertions(1);
    serve(() => new HttpResponse("<html>Maintenance</html>", { status: 200 }));
    await expect(sendJson({ init: { method: "POST" }, url: ENDPOINT, vendor: "Vendor" })).rejects.toThrow(
      "Vendor answered with something other than JSON: <html>Maintenance</html>",
    );
  }, 5000);
});
