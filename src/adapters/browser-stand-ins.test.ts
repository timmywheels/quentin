import { describe, expect, it } from "vitest";
import { sameHost, toApp, toFilm } from "#adapters/browser-stand-ins";

const STAND_INS = { "priya@example.com": "inbox+priya-1@mail.example" };

describe("stand-ins", () => {
  it("sends the app the real value wherever the page wrote the stand-in, in a body or a URL", { timeout: 1000 }, () => {
    expect.assertions(2);
    expect(toApp('{"email":"priya@example.com","name":"Priya"}', STAND_INS)).toBe('{"email":"inbox+priya-1@mail.example","name":"Priya"}');
    expect(toApp("/api/people?q=priya%40example.com", STAND_INS)).toBe("/api/people?q=inbox%2Bpriya-1%40mail.example");
  });

  it("hands the page the stand-in wherever the app answered with the real value", { timeout: 1000 }, () => {
    expect.assertions(2);
    expect(toFilm('{"to":"inbox+priya-1@mail.example","cc":["inbox+priya-1@mail.example"]}', STAND_INS)).toBe('{"to":"priya@example.com","cc":["priya@example.com"]}');
    expect(toFilm("Nothing to swap", STAND_INS)).toBe("Nothing to swap");
  });

  it("swaps the longest value first, so one that holds another is swapped whole", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect(toFilm("inbox+priya-10@mail.example and inbox+priya-1@mail.example", { "a@example.com": "inbox+priya-1@mail.example", "b@example.com": "inbox+priya-10@mail.example" })).toBe(
      "b@example.com and a@example.com",
    );
  });
});

describe("which calls are rewritten", () => {
  it("rewrites only calls to the page's own host, on any port, never a third party's", { timeout: 1000 }, () => {
    expect.assertions(1);
    expect([
      sameHost("http://localhost:8000/api/people", "http://localhost:3000/people"),
      sameHost("https://vendor.example/collect", "http://localhost:3000/people"),
      sameHost("http://localhost:3000/api", ""),
    ]).toStrictEqual([true, false, false]);
  });
});
