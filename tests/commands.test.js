import { describe, expect, test } from "bun:test";
import Command from "../plugins/tubehaus-commands/index.js";
import { channelRef } from "../lib/tubehaus.js";
import { channel, fakeTubeHaus, video } from "./helpers.js";

const UCID = "UCuAXFkgsw1L7xaCfnd5JJOw";
const commandWith = (routes, settings = {}) => {
  const th = fakeTubeHaus(routes);
  const command = new Command();
  command.configure({ instanceUrl: "https://tube.example.com", ...settings });
  command.init({ fetch: th.fetch });
  return { command, calls: th.calls };
};

describe("channelRef", () => {
  test("reads IDs, handles and channel links", () => {
    expect(channelRef(UCID)).toBe(UCID);
    expect(channelRef("@somechannel")).toBe("@somechannel");
    expect(channelRef(`https://www.youtube.com/channel/${UCID}/videos`)).toBe(UCID);
    expect(channelRef("youtube.com/@somechannel")).toBe("@somechannel");
    expect(channelRef("https://tube.example.com/@some.channel")).toBe("@some.channel");
  });

  test("anything else is a name to search for", () => {
    for (const input of ["Some Channel", "@x", "https://example.com/watch?v=abc", "UC123", "@a/../b", "https://example.com/%zz", "%E0%A4%A"]) {
      expect(channelRef(input)).toBeNull();
    }
  });
});

describe("trending", () => {
  test("with no arguments, or 'trending'", async () => {
    for (const args of ["", "trending", "Trending"]) {
      const { command, calls } = commandWith({ "/api/v1/trending": [video()] }, { region: "de" });
      const result = await command.execute(args, { locale: "fr-FR" });
      expect(result).toMatchObject({ title: "Trending on TubeHaus", html: "", searchType: "videos", totalPages: 1 });
      expect(result.results).toHaveLength(1);
      expect(Object.fromEntries(calls[0].params)).toEqual({ region: "DE", hl: "fr" });
    }
  });

  test("in a three-letter language too", async () => {
    const { command, calls } = commandWith({ "/api/v1/trending": [] });
    await command.execute("", { locale: "fil-PH" });
    expect(calls[0].params.get("hl")).toBe("fil");
  });

  test("of one kind; an unknown kind shows the whole list", async () => {
    const one = commandWith({ "/api/v1/trending": [] });
    expect((await one.command.execute("trending music")).title).toBe("Trending music on TubeHaus");
    expect(one.calls[0].params.get("type")).toBe("music");

    const unknown = commandWith({ "/api/v1/trending": [] });
    expect((await unknown.command.execute("trending films")).title).toBe("Trending on TubeHaus");
    expect(unknown.calls[0].params.has("type")).toBe(false);
  });
});

describe("a channel's latest uploads", () => {
  test("by handle: straight to the channel", async () => {
    const { command, calls } = commandWith({ "/api/v1/channels/@somechannel/videos": { videos: [video({ author: "Some Channel" })] } });
    const result = await command.execute("@somechannel");
    expect(calls.map((c) => c.path)).toEqual(["/api/v1/channels/@somechannel/videos"]);
    expect(result.title).toBe("Latest from Some Channel");
    expect(result.results[0]).toMatchObject({ url: "https://tube.example.com/watch?v=dQw4w9WgXcQ", source: "Some Channel / TubeHaus" });
  });

  test("by name: the first channel TubeHaus finds", async () => {
    const { command, calls } = commandWith({
      "/api/v1/search": [video(), channel({ author: "Found It" })],
      [`/api/v1/channels/${UCID}/videos`]: { videos: [video(), video({ videoId: "eeeeeeeeeee" })] },
    });
    const result = await command.execute("found it");
    expect(Object.fromEntries(calls[0].params)).toMatchObject({ q: "found it", type: "channel" });
    expect(result.title).toBe("Latest from Found It");
    expect(result.results).toHaveLength(2);
  });

  test("no such channel", async () => {
    const { command, calls } = commandWith({ "/api/v1/search": [video()] });
    const result = await command.execute("nobody here");
    expect(result).toMatchObject({ title: 'No channel found for "nobody here"', results: [] });
    expect(calls).toHaveLength(1);
  });

  test("no channel with that handle or ID: TubeHaus' 404 is a page, not an error", async () => {
    for (const ref of ["@nobodyhere", UCID]) {
      const { command } = commandWith({
        [`/api/v1/channels/${ref}/videos`]: Response.json({ error: "Couldn't find that page" }, { status: 404 }),
      });
      expect(await command.execute(ref)).toMatchObject({ title: `No channel found for "${ref}"`, results: [] });
    }
  });

  test("a 404 that isn't TubeHaus' (another server at the Instance URL) is still an error", async () => {
    const { command } = commandWith({});
    await expect(command.execute("@somechannel", { authenticated: false })).rejects.toThrow("HTTP 404");
  });

  test("/c/ and /user/ links and handles in other scripts: TubeHaus resolves them, no search", async () => {
    const cases = [
      ["https://www.youtube.com/c/SomeName", "https://www.youtube.com/c/SomeName"],
      ["youtube.com/user/LegacyName/videos", "https://www.youtube.com/user/LegacyName"],
      ["@ñandú", "https://www.youtube.com/@%C3%B1and%C3%BA"],
      ["https://tube.example.com/@%C3%B1and%C3%BA", "https://www.youtube.com/@%C3%B1and%C3%BA"],
    ];
    for (const [input, asked] of cases) {
      const { command, calls } = commandWith({
        "/api/v1/resolveurl": { ucid: UCID, browseId: UCID, pageType: "WEB_PAGE_TYPE_CHANNEL" },
        [`/api/v1/channels/${UCID}/videos`]: { videos: [video({ author: "Some Channel" })] },
      });
      const result = await command.execute(input);
      expect(calls.map((c) => c.path)).toEqual(["/api/v1/resolveurl", `/api/v1/channels/${UCID}/videos`]);
      expect(calls[0].params.get("url")).toBe(asked);
      expect(result.title).toBe("Latest from Some Channel");
    }
  });

  test("a link to something else, or one TubeHaus can't resolve, is no channel: never a search for its text", async () => {
    const watch = commandWith({});
    expect((await watch.command.execute("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).title).toContain("No channel found");
    expect(watch.calls).toHaveLength(0);

    for (const answer of [Response.json({ error: "Couldn't find that page" }, { status: 404 }), { videoId: "dQw4w9WgXcQ", pageType: "WEB_PAGE_TYPE_WATCH" }]) {
      const { command, calls } = commandWith({ "/api/v1/resolveurl": answer });
      expect((await command.execute("https://www.youtube.com/c/Nobody")).title).toBe('No channel found for "https://www.youtube.com/c/Nobody"');
      expect(calls.map((c) => c.path)).toEqual(["/api/v1/resolveurl"]);
    }
  });

  test("a name with a slash in it is still a name", async () => {
    const { command, calls } = commandWith({ "/api/v1/search": [] });
    await command.execute("AC/DC");
    expect(calls.map((c) => c.path)).toEqual(["/api/v1/search"]);
    expect(calls[0].params.get("q")).toBe("AC/DC");
  });

  test("an unknown Results setting shows TubeHaus links, not nothing", async () => {
    const { command } = commandWith({ "/api/v1/trending": [video()] }, { results: "bogus" });
    expect((await command.execute("")).results.map((r) => r.url)).toEqual(["https://tube.example.com/watch?v=dQw4w9WgXcQ"]);
  });

  test("results follow the Results and Public URL settings", async () => {
    const { command } = commandWith(
      { "/api/v1/channels/@somechannel/videos": { videos: [video()] } },
      { instanceUrl: "http://tubehaus:3010", publicUrl: "https://tube.example.com", results: "both" },
    );
    const { results } = await command.execute("@somechannel", { signProxyUrl: (u) => `/p?u=${u}` });
    expect(results.map((r) => r.url)).toEqual([
      "https://tube.example.com/watch?v=dQw4w9WgXcQ",
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    ]);
    expect(results[0].thumbnail).toBe("https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg");
  });
});

describe("problems", () => {
  test("degoog's rate limit applies: every use can send TubeHaus to YouTube twice", () => {
    expect(new Command().respectRateLimiting).toBe(true);
  });

  test("not set up yet", async () => {
    const command = new Command();
    command.configure({});
    expect(await command.isConfigured()).toBe(false);
    expect((await command.execute("trending")).title).toContain("set the Instance URL");
  });

  test("the reason is shown only to whoever has unlocked degoog's settings", async () => {
    const routes = { "/api/v1/trending": new Response("down", { status: 502 }) };
    expect((await commandWith(routes).command.execute("", { authenticated: true })).title).toBe("TubeHaus: the instance answered HTTP 502");
    await expect(commandWith(routes).command.execute("", { authenticated: false })).rejects.toThrow("HTTP 502");
  });

  test("a web page instead of JSON, like a login page, says so", async () => {
    const routes = { "/api/v1/trending": new Response("<html><body>Sign in</body></html>", { headers: { "content-type": "text/html" } }) };
    expect((await commandWith(routes).command.execute("", { authenticated: true })).title).toContain("login page");
  });

  test("a redirect's target is shown, as the command's reasons are only for whoever has unlocked degoog's settings", async () => {
    const routes = { "/api/v1/trending": new Response(null, { status: 302, headers: { location: "https://login.example.com/x" } }) };
    expect((await commandWith(routes).command.execute("", { authenticated: true })).title).toContain("https://login.example.com");
  });

  test("same rules as the engine: no login over plain HTTP, no redirects", async () => {
    const plain = commandWith({ "/api/v1/trending": [] }, { instanceUrl: "http://tube.example.com", username: "me", password: "pw" });
    await expect(plain.command.execute("")).rejects.toThrow(/plain HTTP/);
    expect(plain.calls).toHaveLength(0);

    const inUrl = commandWith({ "/api/v1/trending": [] }, { instanceUrl: "http://me:pw@tube.example.com" });
    expect((await inUrl.command.execute("", { authenticated: true })).title).toContain("Username / Password");
    expect(inUrl.calls).toHaveLength(0);

    const secure = commandWith({ "/api/v1/trending": [] }, { username: "me", password: "pw" });
    await secure.command.execute("");
    expect(secure.calls[0].init).toMatchObject({ redirect: "manual", headers: { Authorization: `Basic ${btoa("me:pw")}` } });
    expect(secure.calls[0].init.signal).toBeInstanceOf(AbortSignal);
  });
});
