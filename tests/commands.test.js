import { describe, expect, test } from "bun:test";
import Command, { channelRef } from "../plugins/tubehaus-commands/index.js";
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

  test("same rules as the engine: no login over plain HTTP, no redirects", async () => {
    const plain = commandWith({ "/api/v1/trending": [] }, { instanceUrl: "http://tube.example.com", username: "me", password: "pw" });
    await expect(plain.command.execute("")).rejects.toThrow(/plain HTTP/);
    expect(plain.calls).toHaveLength(0);

    const secure = commandWith({ "/api/v1/trending": [] }, { username: "me", password: "pw" });
    await secure.command.execute("");
    expect(secure.calls[0].init).toMatchObject({ redirect: "manual", headers: { Authorization: `Basic ${btoa("me:pw")}` } });
    expect(secure.calls[0].init.signal).toBeInstanceOf(AbortSignal);
  });
});
