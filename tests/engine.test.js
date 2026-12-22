import { describe, expect, test } from "bun:test";
import Engine, { parseQuery } from "../engines/tubehaus-videos/index.js";
import { channel, fakeTubeHaus, playlist, video } from "./helpers.js";

const NOW = Date.now();
const engineWith = (settings = {}) => {
  const engine = new Engine();
  engine.configure({ instanceUrl: "https://tube.example.com", ...settings });
  return engine;
};
const search = async (settings, query, items, context = {}) => {
  const th = fakeTubeHaus({ "/api/v1/search": items });
  const results = await engineWith(settings).executeSearch(query, 1, context.timeFilter, { fetch: th.fetch, ...context });
  return { results, calls: th.calls, params: th.calls[0]?.params };
};

describe("filter words", () => {
  test("are taken out of the search text and become TubeHaus options", () => {
    expect(parseQuery("lofi length:long sort:new is:4k is:hdr has:subtitles beats")).toEqual({
      text: "lofi beats",
      mode: null,
      search: { duration: "long", sort: "upload_date", features: "4k,hdr,subtitles" },
    });
    expect(parseQuery("Type:Channel SORT:views cats").search).toEqual({ type: "channel", sort: "view_count" });
    expect(parseQuery("is:creativecommons has:location x").search.features).toBe("creative_commons,location");
  });

  test("unknown words, values and inherited keys stay in the text", () => {
    for (const query of ["type:o negative", "https://example.com/x", "length:forever", "constructor:x", "is:__proto__", "sort:toString"]) {
      expect(parseQuery(query)).toEqual({ text: query, mode: null, search: {} });
    }
  });

  test("yt: and th: still choose the links, as a first word or a prefix", () => {
    expect(parseQuery("yt: cats")).toMatchObject({ text: "cats", mode: "youtube" });
    expect(parseQuery("th:cats")).toMatchObject({ text: "cats", mode: "tubehaus" });
    expect(parseQuery("length:short yt: cats")).toMatchObject({ text: "cats", mode: "youtube", search: { duration: "short" } });
  });

  test("a filter word right after a yt: / th: prefix is still a filter word", () => {
    expect(parseQuery("yt:length:long cats")).toEqual({ text: "cats", mode: "youtube", search: { duration: "long" } });
    expect(parseQuery("th:type:o negative")).toEqual({ text: "type:o negative", mode: "tubehaus", search: {} });
  });

  test("are sent with the search", async () => {
    const { params } = await search({}, "lofi length:medium sort:rating is:live", []);
    expect(Object.fromEntries(params)).toMatchObject({ q: "lofi", duration: "medium", sort: "rating", features: "live", type: "all" });
  });

  test("a query of filter words only doesn't search", async () => {
    const { calls, results } = await search({}, "length:long is:hd", [video()]);
    expect(calls).toHaveLength(0);
    expect(results).toEqual([]);
  });

  test("degoog's time, language and region filters still apply", async () => {
    const { params } = await search({}, "cats", [], { timeFilter: "week", lang: "de", region: "at" });
    expect(Object.fromEntries(params)).toMatchObject({ date: "week", hl: "de", region: "AT" });
  });

  test("each of degoog's time filters is one TubeHaus knows", async () => {
    const date = async (timeFilter) => (await search({}, "cats", [], { timeFilter })).params.get("date");
    expect(await date("hour")).toBe("hour");
    expect(await date("day")).toBe("today");
    expect(await date("month")).toBe("month");
    expect(await date("year")).toBe("year");
    expect(await date("any")).toBeNull();
  });

  test("every language degoog has goes to TubeHaus, which ignores Accept-Language", async () => {
    const hl = async (lang) => (await search({}, "cats", [], { lang })).params.get("hl");
    expect(await hl("ko")).toBe("ko");
    expect(await hl("nl")).toBe("nl");
    expect(await hl("fil")).toBe("fil");
    expect(await hl("pt-BR")).toBe("pt");
    expect(await hl("x1")).toBeNull();
    expect(await hl(undefined)).toBeNull();
  });
});

// Lists instead of a search: what the TubeHaus Commands bang command showed
const list = async (query, routes, { context = {}, page = 1, settings = {} } = {}) => {
  const th = fakeTubeHaus(routes);
  const results = await engineWith(settings).executeSearch(query, page, undefined, { fetch: th.fetch, ...context });
  return { results, calls: th.calls };
};

describe("trending", () => {
  test("is:trending shows TubeHaus' trending list instead of searching", async () => {
    const { results, calls } = await list("is:trending", { "/api/v1/trending": [video()] }, { context: { lang: "de", region: "at" } });
    expect(calls.map((c) => c.path)).toEqual(["/api/v1/trending"]);
    expect(Object.fromEntries(calls[0].params)).toEqual({ hl: "de", region: "AT" });
    expect(results.map((r) => r.url)).toEqual(["https://tube.example.com/watch?v=dQw4w9WgXcQ"]);
  });

  test("trending:music for one kind; an unknown kind stays search text", async () => {
    const music = await list("trending:music", { "/api/v1/trending": [] });
    expect(music.calls[0].params.get("type")).toBe("music");
    const films = await list("trending:films", { "/api/v1/search": [] });
    expect(films.calls.map((c) => c.path)).toEqual(["/api/v1/search"]);
    expect(films.calls[0].params.get("q")).toBe("trending:films");
  });

  test("other words and filters don't change it; yt: / th: still choose the links", async () => {
    const { results, calls } = await list("yt: is:trending cats length:long", { "/api/v1/trending": [video()] });
    expect(calls.map((c) => c.path)).toEqual(["/api/v1/trending"]);
    expect(calls[0].params.has("duration")).toBe(false);
    expect(results.map((r) => r.url)).toEqual(["https://www.youtube.com/watch?v=dQw4w9WgXcQ"]);
  });

  test("is one page: page 2 asks for nothing", async () => {
    const { results, calls } = await list("is:trending", { "/api/v1/trending": [video()] }, { page: 2 });
    expect(results).toEqual([]);
    expect(calls).toHaveLength(0);
  });
});

describe("a channel's latest uploads", () => {
  const UCID = "UCuAXFkgsw1L7xaCfnd5JJOw";
  const uploads = { videos: [video({ author: "Some Channel" })] };
  const notFound = () => Response.json({ error: "Couldn't find that page" }, { status: 404 });
  // As degoog's: an answer that isn't ok fails the search
  const sentinel = (response) => {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
  };

  test("channel: with a handle (its @ can be left out), an ID or a /channel/ link goes straight to it", async () => {
    for (const [query, path] of [
      ["channel:@somechannel", "/api/v1/channels/@somechannel/videos"],
      ["channel:somechannel", "/api/v1/channels/@somechannel/videos"],
      [`channel:${UCID}`, `/api/v1/channels/${UCID}/videos`],
      [`channel:https://www.youtube.com/channel/${UCID}/videos`, `/api/v1/channels/${UCID}/videos`],
    ]) {
      const { results, calls } = await list(query, { [path]: uploads });
      expect(calls.map((c) => c.path)).toEqual([path]);
      expect(results.map((r) => r.url)).toEqual(["https://tube.example.com/watch?v=dQw4w9WgXcQ"]);
    }
  });

  test("/c/ and /user/ links and handles in other scripts: TubeHaus resolves them, the link keeps its case", async () => {
    for (const [query, asked] of [
      ["channel:https://www.youtube.com/c/LinusTechTips", "https://www.youtube.com/c/LinusTechTips"],
      ["channel:youtube.com/user/LegacyName", "https://www.youtube.com/user/LegacyName"],
      ["channel:@ñandú", "https://www.youtube.com/@%C3%B1and%C3%BA"],
      ["channel:ñandú", "https://www.youtube.com/@%C3%B1and%C3%BA"],
    ]) {
      const { results, calls } = await list(query, {
        "/api/v1/resolveurl": { ucid: UCID, pageType: "WEB_PAGE_TYPE_CHANNEL" },
        [`/api/v1/channels/${UCID}/videos`]: uploads,
      });
      expect(calls.map((c) => c.path)).toEqual(["/api/v1/resolveurl", `/api/v1/channels/${UCID}/videos`]);
      expect(calls[0].params.get("url")).toBe(asked);
      expect(results).toHaveLength(1);
    }
  });

  test("no such channel, or a link to something else: no results, not an error", async () => {
    const missing = await list("channel:@nobodyhere", { "/api/v1/channels/@nobodyhere/videos": notFound() }, { context: { sentinel } });
    expect(missing.results).toEqual([]);

    const unresolved = await list("channel:youtube.com/c/Nobody", { "/api/v1/resolveurl": notFound() }, { context: { sentinel } });
    expect(unresolved.calls.map((c) => c.path)).toEqual(["/api/v1/resolveurl"]);
    expect(unresolved.results).toEqual([]);

    const watch = await list("channel:https://www.youtube.com/watch?v=dQw4w9WgXcQ", {});
    expect(watch.results).toEqual([]);
    expect(watch.calls).toHaveLength(0);
  });

  test("a resolved ID that isn't a channel's never goes into a path", async () => {
    for (const ucid of ["UC/../../x", "@somechannel", null, 5]) {
      const { results, calls } = await list("channel:youtube.com/c/SomeName", { "/api/v1/resolveurl": { ucid } });
      expect(calls.map((c) => c.path)).toEqual(["/api/v1/resolveurl"]);
      expect(results).toEqual([]);
    }
  });

  test("TubeHaus failing, or another server's 404, is still an error", async () => {
    const down = { "/api/v1/channels/@somechannel/videos": new Response("down", { status: 502 }) };
    await expect(list("channel:@somechannel", down, { context: { sentinel } })).rejects.toThrow("HTTP 502");
    await expect(list("channel:@somechannel", {}, { context: { sentinel } })).rejects.toThrow("HTTP 404");
  });

  test("channel: wins over is:trending, and its value isn't search text", () => {
    expect(parseQuery("is:trending Channel:@Some.Channel cats")).toEqual({
      text: "cats",
      mode: null,
      search: {},
      list: { channel: "@Some.Channel" },
    });
  });
});

describe("search inside a channel", () => {
  const UCID = "UCuAXFkgsw1L7xaCfnd5JJOw";
  const found = [video({ author: "Some Channel" })];

  test("channel: with other words searches that channel's videos for them", async () => {
    const { results, calls } = await list("channel:@somechannel iphone review", { "/api/v1/channels/@somechannel/search": found });
    expect(calls.map((c) => c.path)).toEqual(["/api/v1/channels/@somechannel/search"]);
    expect(calls[0].params.get("q")).toBe("iphone review");
    expect(calls[0].params.get("page")).toBe("1");
    expect(results.map((r) => r.url)).toEqual(["https://tube.example.com/watch?v=dQw4w9WgXcQ"]);
  });

  test("has more pages, unlike a channel's uploads", async () => {
    const { results, calls } = await list("channel:@somechannel iphone", { "/api/v1/channels/@somechannel/search": found }, { page: 3 });
    expect(calls[0].params.get("page")).toBe("3");
    expect(results).toHaveLength(1);
  });

  test("a link is resolved first, as for the uploads", async () => {
    const { calls } = await list("iphone channel:https://www.youtube.com/c/SomeName", {
      "/api/v1/resolveurl": { ucid: UCID },
      [`/api/v1/channels/${UCID}/search`]: found,
    });
    expect(calls.map((c) => c.path)).toEqual(["/api/v1/resolveurl", `/api/v1/channels/${UCID}/search`]);
    expect(calls[1].params.get("q")).toBe("iphone");
  });

  test("no such channel: no results, not an error", async () => {
    const sentinel = (response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
    };
    const missing = Response.json({ error: "Couldn't find that page" }, { status: 404 });
    const { results } = await list("channel:@nobodyhere iphone", { "/api/v1/channels/@nobodyhere/search": missing }, { context: { sentinel } });
    expect(results).toEqual([]);
  });
});

describe("a channel's Shorts, live streams and playlists", () => {
  const UCID = "UCuAXFkgsw1L7xaCfnd5JJOw";

  test("is:shorts, is:live and type:playlist pick the channel's tab", async () => {
    const cases = [
      ["channel:@somechannel is:shorts", "shorts", { videos: [video({ videoId: "sssssssssss", short: true })] }, "https://www.youtube.com/shorts/sssssssssss"],
      ["channel:@somechannel is:live", "streams", { videos: [video({ isUpcoming: true, lengthSeconds: 0 })] }, "https://www.youtube.com/watch?v=dQw4w9WgXcQ"],
      ["type:playlist channel:@somechannel", "playlists", { playlists: [playlist()] }, "https://www.youtube.com/playlist?list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf"],
    ];
    for (const [query, tab, answer, url] of cases) {
      const path = `/api/v1/channels/@somechannel/${tab}`;
      const { results, calls } = await list(`yt: ${query}`, { [path]: answer });
      expect(calls.map((c) => c.path)).toEqual([path]);
      expect(results.map((r) => r.url)).toEqual([url]);
    }
  });

  test("a link is resolved first, as for the uploads", async () => {
    const { calls } = await list("channel:youtube.com/c/SomeName is:shorts", {
      "/api/v1/resolveurl": { ucid: UCID },
      [`/api/v1/channels/${UCID}/shorts`]: { videos: [] },
    });
    expect(calls.map((c) => c.path)).toEqual(["/api/v1/resolveurl", `/api/v1/channels/${UCID}/shorts`]);
  });

  test("a channel's Shorts show even with Hide Shorts on", async () => {
    const { results } = await list("channel:@somechannel is:shorts", {
      "/api/v1/channels/@somechannel/shorts": { videos: [video({ short: true })] },
    }, { settings: { hideShorts: "true" } });
    expect(results).toHaveLength(1);
  });

  test("no such channel: no results, not an error", async () => {
    const sentinel = (response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
    };
    const missing = Response.json({ error: "Couldn't find that page" }, { status: 404 });
    const { results } = await list("channel:@nobodyhere type:playlist", { "/api/v1/channels/@nobodyhere/playlists": missing }, { context: { sentinel } });
    expect(results).toEqual([]);
  });
});

describe("is:shorts in a search", () => {
  const items = [video(), video({ videoId: "sssssssssss", short: true })];

  test("keeps only the Shorts, and isn't sent as search text", async () => {
    const { results, params } = await search({}, "lofi is:shorts", items);
    expect(params.get("q")).toBe("lofi");
    expect(params.has("features")).toBe(false);
    expect(results.map((r) => r.url)).toEqual(["https://tube.example.com/watch?v=sssssssssss"]);
  });

  test("wins over Hide Shorts", async () => {
    const { results } = await search({ hideShorts: "true" }, "lofi is:shorts", items);
    expect(results.map((r) => r.url)).toEqual(["https://tube.example.com/watch?v=sssssssssss"]);
  });
});

describe("pages", () => {
  // degoog's pagination()
  const withPages = () => {
    const reported = [];
    return { reported, context: { pagination: (info) => reported.push(info) } };
  };

  test("trending and a channel's lists tell degoog they have one page, so it offers no Next", async () => {
    const cases = [
      ["is:trending", { "/api/v1/trending": [video()] }],
      ["channel:@somechannel", { "/api/v1/channels/@somechannel/videos": { videos: [video()] } }],
      ["channel:@somechannel is:live", { "/api/v1/channels/@somechannel/streams": { videos: [video()] } }],
    ];
    for (const [query, routes] of cases) {
      for (const page of [1, 2]) {
        const { reported, context } = withPages();
        await list(query, routes, { context, page });
        expect(reported).toEqual([{ total: 1 }]);
      }
    }
  });

  test("a search asks for the page degoog wants", async () => {
    const { calls } = await list("cats", { "/api/v1/search": [video()] }, { page: 3 });
    expect(calls[0].params.get("page")).toBe("3");
  });

  test("searches, also inside a channel, leave the page count to degoog", async () => {
    for (const [query, routes] of [
      ["cats", { "/api/v1/search": [video()] }],
      ["channel:@somechannel iphone", { "/api/v1/channels/@somechannel/search": [video()] }],
    ]) {
      const { reported, context } = withPages();
      await list(query, routes, { context });
      expect(reported).toEqual([]);
    }
  });
});

describe("result kinds", () => {
  test("channels and playlists are asked for by default and can be turned off", async () => {
    expect((await search({}, "cats", [])).params.get("type")).toBe("all");
    expect((await search({ channelsAndPlaylists: "false" }, "cats", [])).params.get("type")).toBe("video");
    expect((await search({ channelsAndPlaylists: "false" }, "type:playlist cats", [])).params.get("type")).toBe("playlist");
  });

  test("a video", async () => {
    const { results } = await search({}, "cats", [video()]);
    expect(results).toEqual([{
      title: "A video",
      snippet: "2 years ago • 5 views | Some text here",
      thumbnail: "https://tube.example.com/vi/dQw4w9WgXcQ/mqdefault.jpg",
      duration: "3:32",
      url: "https://tube.example.com/watch?v=dQw4w9WgXcQ",
      source: "A channel / TubeHaus",
    }]);
  });

  test("a Short opens in YouTube's Shorts player; TubeHaus keeps its own link", async () => {
    const { results } = await search({ results: "both" }, "cats", [video({ videoId: "sssssssssss", short: true })]);
    expect(results.map((r) => r.url)).toEqual([
      "https://tube.example.com/watch?v=sssssssssss",
      "https://www.youtube.com/shorts/sssssssssss",
    ]);
  });

  test("live now and upcoming videos say so in place of the length", async () => {
    const { results } = await search({}, "cats", [
      video({ videoId: "lllllllllll", liveNow: true, lengthSeconds: 0 }),
      video({ videoId: "uuuuuuuuuuu", isUpcoming: true, lengthSeconds: 0, publishedText: "Scheduled for 12/20/26, 8:00 PM" }),
    ]);
    expect(results.map((r) => r.duration)).toEqual(["LIVE", "Upcoming"]);
    expect(results[1].snippet).toContain("Scheduled for 12/20/26, 8:00 PM");
  });

  test("a channel", async () => {
    const { results } = await search({}, "cats", [channel()]);
    expect(results).toEqual([{
      title: "Some Channel",
      snippet: "@somechannel • 1.2M subscribers | About this channel",
      thumbnail: "https://tube.example.com/ggpht/abc=s176-c-k",
      duration: "Channel",
      url: "https://tube.example.com/channel/UCuAXFkgsw1L7xaCfnd5JJOw",
      source: "TubeHaus",
    }]);
  });

  test("an unknown Results setting shows TubeHaus links, not nothing", async () => {
    for (const results of ["bogus", "", 5]) {
      const found = (await search({ results }, "cats", [video()])).results;
      expect(found.map((r) => r.url)).toEqual(["https://tube.example.com/watch?v=dQw4w9WgXcQ"]);
    }
  });

  test("a playlist", async () => {
    const { results } = await search({ results: "youtube" }, "cats", [playlist()]);
    expect(results).toEqual([{
      title: "A playlist",
      snippet: "12 videos",
      thumbnail: "https://tube.example.com/vi/aaaaaaaaaaa/mqdefault.jpg",
      duration: "Playlist",
      url: "https://www.youtube.com/playlist?list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf",
      source: "Owner / YouTube",
    }]);
  });

  test("a channel picture is only taken from YouTube's picture hosts", async () => {
    for (const url of ["https://evil.example/a.jpg", "http://yt3.ggpht.com/a", "javascript:alert(1)", "https://yt3.ggpht.com:8443/a"]) {
      const { results } = await search({}, "cats", [channel({ authorThumbnails: [{ url, width: 176 }] })]);
      expect(results[0].thumbnail).toBeUndefined();
    }
    const { results } = await search({}, "cats", [channel({ authorThumbnails: [{ url: "https://yt3.googleusercontent.com/x=s176", width: 176 }] })]);
    expect(results[0].thumbnail).toBe("https://yt3.googleusercontent.com/x=s176");
  });

  test("items with bad IDs, unknown kinds or wrong types are skipped or cleaned", async () => {
    const items = [
      null, "x", 42, [], { type: "hashtag", title: "#cats" },
      video({ videoId: "bad" }), channel({ authorId: "UC-too-short" }), playlist({ playlistId: "PL/../x" }),
      video({ videoId: "bbbbbbbbbbb", title: { x: 1 }, author: [], description: 5, publishedText: {}, liveNow: "yes" }),
    ];
    const { results } = await search({}, "cats", items);
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ title: "bbbbbbbbbbb", source: "TubeHaus", snippet: "5 views", duration: "3:32" });
  });
});

describe("less filler", () => {
  test("videos from YouTube's own titled rows are left out", async () => {
    const { results } = await search({}, "cats", [video(), video({ videoId: "ccccccccccc", section: "People also watched" })]);
    expect(results.map((r) => r.url)).toEqual(["https://tube.example.com/watch?v=dQw4w9WgXcQ"]);
  });

  test("Shorts are left out only with Hide Shorts on", async () => {
    const items = [video(), video({ videoId: "sssssssssss", short: true })];
    expect((await search({}, "cats", items)).results).toHaveLength(2);
    expect((await search({ hideShorts: "true" }, "cats", items)).results).toHaveLength(1);
  });
});

describe("upload dates", () => {
  test("only for videos from the last week", async () => {
    const day = (secondsAgo) => new Date((NOW / 1000 - secondsAgo) * 1000).toISOString().slice(0, 10);
    const items = [
      video({ videoId: "aaaaaaaaaaa", published: NOW / 1000 - 3 * 86400 }),
      video({ videoId: "bbbbbbbbbbb", published: NOW / 1000 - 30 * 86400 }),
      video({ videoId: "ccccccccccc", published: NOW / 1000 + 86400 }),
      video({ videoId: "ddddddddddd", published: "soon" }),
    ];
    const { results } = await search({}, "cats", items);
    expect(results.map((r) => r.publishedAt)).toEqual([day(3 * 86400), undefined, undefined, undefined]);
  });
});

describe("pictures and links never show a separate Instance URL", () => {
  test("with a Public URL, pictures come from YouTube's servers", async () => {
    const { results } = await search(
      { instanceUrl: "http://tubehaus:3010", publicUrl: "https://tube.example.com" },
      "cats",
      [video(), channel(), playlist()],
      { signProxyUrl: (u) => `/api/proxy/image?url=${encodeURIComponent(u)}` },
    );
    expect(results.map((r) => r.thumbnail)).toEqual([
      `/api/proxy/image?url=${encodeURIComponent("https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg")}`,
      `/api/proxy/image?url=${encodeURIComponent("https://yt3.ggpht.com/abc=s176-c-k")}`,
      `/api/proxy/image?url=${encodeURIComponent("https://i.ytimg.com/vi/aaaaaaaaaaa/mqdefault.jpg")}`,
    ]);
    expect(JSON.stringify(results)).not.toContain("tubehaus:3010");
    expect(results.every((r) => r.url.startsWith("https://tube.example.com/"))).toBe(true);
  });
});

describe("pictures with a login", () => {
  test("come from YouTube's servers: degoog's image proxy can't log in to TubeHaus", async () => {
    const { results } = await search({ username: "me", password: "pw" }, "cats", [video(), channel()]);
    expect(results.map((r) => r.thumbnail)).toEqual([
      "https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg",
      "https://yt3.ggpht.com/abc=s176-c-k",
    ]);
  });
});

describe("security", () => {
  test("no login over plain HTTP: refused before any request", async () => {
    const th = fakeTubeHaus({ "/api/v1/search": [] });
    const engine = engineWith({ instanceUrl: "http://tube.example.com", username: "me", password: "pw" });
    await expect(engine.executeSearch("cats", 1, undefined, { fetch: th.fetch })).rejects.toThrow(/plain HTTP/);
    expect(th.calls).toHaveLength(0);
  });

  test("no login over plain HTTP to this machine either: degoog's outgoing proxies would see it", async () => {
    for (const instanceUrl of ["http://localhost:3010", "http://127.0.0.1:3010", "http://[::1]:3010"]) {
      const th = fakeTubeHaus({ "/api/v1/search": [] });
      const engine = engineWith({ instanceUrl, username: "me", password: "pw" });
      await expect(engine.executeSearch("cats", 1, undefined, { fetch: th.fetch })).rejects.toThrow(/plain HTTP/);
      expect(th.calls).toHaveLength(0);
    }
  });

  test("a login written into the Instance URL is refused before any request, and never shown", async () => {
    for (const instanceUrl of ["http://me:pw@tube.example.com", "https://me:pw@tube.example.com", "https://me@tube.example.com"]) {
      const th = fakeTubeHaus({ "/api/v1/search": [video()] });
      const err = await engineWith({ instanceUrl }).executeSearch("cats", 1, undefined, { fetch: th.fetch }).catch((e) => e);
      expect(err).toBeInstanceOf(Error);
      expect(err.message).toContain("Username / Password");
      expect(err.message).not.toMatch(/me:pw|me@/);
      expect(th.calls).toHaveLength(0);
    }
  });

  test("only http:// and https:// addresses make links", async () => {
    for (const settings of [{ publicUrl: "javascript:alert(1);//x" }, { publicUrl: "https://me:pw@tube.example.com" }, { instanceUrl: "ftp://tube.example.com" }]) {
      const th = fakeTubeHaus({ "/api/v1/search": [video()] });
      await expect(engineWith(settings).executeSearch("cats", 1, undefined, { fetch: th.fetch })).rejects.toThrow(/Instance URL|Public URL/);
      expect(th.calls).toHaveLength(0);
    }
  });

  test("TubeHaus' errors about YouTube get degoog's matching status", async () => {
    const engineError = (status, message, opts) => Object.assign(new Error(message), { status, ...opts });
    const sentinel = () => {
      throw new Error("generic");
    };
    const cases = [
      ["YouTube answered 429", { status: "rate_limited", httpStatus: 429 }, "limiting"],
      ["YouTube is busy", { status: "rate_limited", httpStatus: 502 }, "limiting"],
      ["YouTube answered 403", { status: "blocked", httpStatus: 403 }, "refused"],
      ["No connection to YouTube (ProxyError('proxy.internal:8080'))", { status: "network", httpStatus: 502 }, "can't reach YouTube"],
      ["YouTube sent something that isn't JSON", { status: "parse_error", httpStatus: 502 }, "isn't JSON"],
    ];
    for (const [error, expected, says] of cases) {
      const th = fakeTubeHaus({ "/api/v1/search": Response.json({ error }, { status: 502 }) });
      const err = await engineWith().executeSearch("cats", 1, undefined, { fetch: th.fetch, engineError, sentinel }).catch((e) => e);
      expect(err).toMatchObject(expected);
      expect(err.message).toContain(says);
      // degoog shows engine errors to everyone: TubeHaus' details stay out
      expect(err.message).not.toContain("proxy.internal");
    }
  });

  test("other failures still go through degoog's own check", async () => {
    const sentinel = (response) => {
      throw new Error(`generic ${response.status}`);
    };
    for (const answer of [Response.json({ error: "Something went wrong asking YouTube" }, { status: 500 }), new Response("Bad Gateway", { status: 502 })]) {
      const th = fakeTubeHaus({ "/api/v1/search": answer });
      await expect(engineWith().executeSearch("cats", 1, undefined, { fetch: th.fetch, sentinel })).rejects.toThrow("generic");
    }
  });

  test("a failed connection doesn't show visitors the Instance URL's host; the reason is kept for degoog's log", async () => {
    const engineError = (status, message, opts) => Object.assign(new Error(message), { status, ...opts });
    for (const reason of ["getaddrinfo ENOTFOUND tubehaus", "Outgoing host not allowed: tubehaus", "curl: (6) Could not resolve host: tubehaus"]) {
      const cause = new Error(reason);
      const fetch = async () => {
        throw cause;
      };
      const engine = engineWith({ instanceUrl: "http://tubehaus:3010", publicUrl: "https://tube.example.com" });
      for (const context of [{ fetch, engineError }, { fetch }]) {
        const err = await engine.executeSearch("cats", 1, undefined, context).catch((e) => e);
        expect(err.message).toContain("can't reach the Instance URL");
        expect(err.message).not.toContain("tubehaus");
        expect(err.cause).toBe(cause);
        if (context.engineError) expect(err.status).toBe("network");
      }
    }
  });

  test("JSON that isn't a TubeHaus list is an error, not an empty search", async () => {
    const engineError = (status, message, opts) => Object.assign(new Error(message), { status, ...opts });
    const cases = [
      ["cats", "/api/v1/search"],
      ["is:trending", "/api/v1/trending"],
      ["channel:@somechannel", "/api/v1/channels/@somechannel/videos"],
      ["channel:@somechannel type:playlist", "/api/v1/channels/@somechannel/playlists"],
      ["channel:@somechannel iphone", "/api/v1/channels/@somechannel/search"],
    ];
    for (const [query, path] of cases) {
      for (const answer of [{ error: "x" }, { items: [video()] }, null, "x"]) {
        const err = await list(query, { [path]: () => Response.json(answer) }, { context: { engineError } }).catch((e) => e);
        expect(err).toMatchObject({ status: "parse_error" });
        expect(err.message).toContain("isn't a TubeHaus answer");
      }
    }
  });

  test("a web page instead of JSON, like a login page, says so", async () => {
    const th = fakeTubeHaus({ "/api/v1/search": new Response("<!doctype html><title>Sign in</title>", { headers: { "content-type": "text/html" } }) });
    const engineError = (status, message, opts) => Object.assign(new Error(message), { status, ...opts });
    const err = await engineWith().executeSearch("cats", 1, undefined, { fetch: th.fetch, engineError }).catch((e) => e);
    expect(err).toMatchObject({ status: "parse_error", httpStatus: 200 });
    expect(err.message).toContain("login page");
  });

  test("login over https and redirects are never followed", async () => {
    const { calls } = await search({ username: "me", password: "pw" }, "cats", []);
    expect(calls[0].init.redirect).toBe("manual");
    expect(calls[0].init.headers.Authorization).toBe(`Basic ${btoa("me:pw")}`);
  });

  test("a redirect fails the search; degoog shows engine errors to everyone, so not where it goes", async () => {
    const engineError = (status, message, opts) => Object.assign(new Error(message), { status, ...opts });
    for (const status of [301, 302, 303, 307, 308]) {
      const th = fakeTubeHaus({
        "/api/v1/search": new Response(null, { status, headers: { location: "https://login.example.com/x" } }),
      });
      const err = await engineWith().executeSearch("cats", 1, undefined, { fetch: th.fetch, engineError }).catch((e) => e);
      expect(err).toMatchObject({ status: "blocked", httpStatus: status });
      expect(err.message).toContain("redirects");
      expect(err.message).not.toContain("login.example.com");
    }
  });
});
