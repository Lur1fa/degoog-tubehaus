import { describe, expect, test } from "bun:test";
import Suggestions from "../autocomplete/tubehaus-suggestions/index.js";
import { fakeTubeHaus } from "./helpers.js";

const suggest = async (answer, query = "lo", settings = {}, context = {}) => {
  const th = fakeTubeHaus({ "/api/v1/search/suggestions": answer });
  const provider = new Suggestions();
  provider.configure({ instanceUrl: "https://tube.example.com", ...settings });
  const list = await provider.getSuggestions(query, { fetch: th.fetch, ...context });
  return { list, calls: th.calls };
};

describe("TubeHaus suggestions", () => {
  test("YouTube's suggestions, trimmed, without repeats, at most 10", async () => {
    const names = Array.from({ length: 15 }, (_, i) => `lofi ${i}`);
    const { list, calls } = await suggest({ query: "lo", suggestions: [" lofi ", "lofi", 7, null, "", "x".repeat(201), ...names] }, "lo", {}, { lang: "de" });
    expect(list).toEqual(["lofi", ...names.slice(0, 9)]);
    expect(Object.fromEntries(calls[0].params)).toEqual({ q: "lo", hl: "de" });
  });

  test("three-letter languages are asked for too", async () => {
    const { calls } = await suggest({ suggestions: [] }, "lo", {}, { lang: "fil" });
    expect(calls[0].params.get("hl")).toBe("fil");
  });

  test("nothing to ask about, or not set up: no request", async () => {
    expect((await suggest({ suggestions: ["x"] }, "   ")).calls).toHaveLength(0);
    expect((await suggest({ suggestions: ["x"] }, "lo", { instanceUrl: "" })).calls).toHaveLength(0);
  });

  test("an odd answer gives no suggestions; an error answer throws for degoog to log", async () => {
    expect((await suggest({ suggestions: "lofi" })).list).toEqual([]);
    await expect(suggest(new Response("down", { status: 503 }))).rejects.toThrow("HTTP 503");
  });

  test("a web page instead of JSON, like a login page, says so", async () => {
    await expect(suggest(new Response("<html>Sign in</html>", { headers: { "content-type": "text/html" } }))).rejects.toThrow(/login page/);
  });

  test("same rules as the engine: no login over plain HTTP, no redirects, a time limit", async () => {
    await expect(suggest({ suggestions: [] }, "lo", { instanceUrl: "http://tube.example.com", username: "me" })).rejects.toThrow(/plain HTTP/);
    const inUrl = await suggest({ suggestions: [] }, "lo", { instanceUrl: "http://me:pw@tube.example.com" }).catch((e) => e);
    expect(inUrl.message).toContain("Username / Password");
    const { calls } = await suggest({ suggestions: [] });
    expect(calls[0].init.redirect).toBe("manual");
    expect(calls[0].init.signal).toBeInstanceOf(AbortSignal);
  });

  describe("Connect directly", () => {
    // A real server: with the setting on, the request must reach it without degoog's fetch (its outgoing proxies)
    const serve = (answer) => Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => answer() });
    const degoogFetch = (calls) => async (url) => {
      calls.push(url);
      throw new Error("HTTP proxy connection failed: CONNECT tunnel failed with status 503");
    };

    test("on: straight to the Instance URL, past degoog's outgoing proxies", async () => {
      const server = serve(() => Response.json({ suggestions: ["lofi"] }));
      try {
        const calls = [];
        const provider = new Suggestions();
        provider.configure({ instanceUrl: `http://127.0.0.1:${server.port}`, directConnection: "true" });
        expect(await provider.getSuggestions("lo", { fetch: degoogFetch(calls), lang: "de" })).toEqual(["lofi"]);
        expect(calls).toHaveLength(0);
      } finally {
        server.stop(true);
      }
    });

    test("on: redirects are still refused", async () => {
      const server = serve(() => new Response(null, { status: 302, headers: { location: "https://login.example.com/" } }));
      try {
        const provider = new Suggestions();
        provider.configure({ instanceUrl: `http://127.0.0.1:${server.port}`, directConnection: "true" });
        await expect(provider.getSuggestions("lo", { fetch: degoogFetch([]) })).rejects.toThrow(/redirects/);
      } finally {
        server.stop(true);
      }
    });

    test("off, as by default: through degoog's fetch", async () => {
      for (const directConnection of [undefined, "false"]) {
        const calls = [];
        const provider = new Suggestions();
        provider.configure({ instanceUrl: "http://tubehaus:3010", directConnection });
        await expect(provider.getSuggestions("lo", { fetch: degoogFetch(calls) })).rejects.toThrow(/CONNECT/);
        expect(calls).toHaveLength(1);
      }
    });
  });
});
