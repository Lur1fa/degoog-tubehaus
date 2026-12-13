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
});
