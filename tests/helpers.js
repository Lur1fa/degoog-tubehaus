// A stand-in for TubeHaus: answers by path and remembers every request
export const fakeTubeHaus = (routes) => {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const parsed = new URL(url);
    calls.push({ url, path: parsed.pathname, params: parsed.searchParams, init });
    const route = routes[parsed.pathname];
    if (route === undefined) return new Response("not found", { status: 404 });
    const answer = typeof route === "function" ? route(parsed, init) : route;
    return answer instanceof Response ? answer : Response.json(answer);
  };
  return { fetch, calls };
};

export const video = (overrides = {}) => ({
  type: "video",
  videoId: "dQw4w9WgXcQ",
  title: "A video",
  author: "A channel",
  authorId: "UCuAXFkgsw1L7xaCfnd5JJOw",
  description: "Some  text\nhere",
  publishedText: "2 years ago",
  viewCountText: "5 views",
  published: 1700000000,
  lengthSeconds: 212,
  liveNow: false,
  ...overrides,
});

export const channel = (overrides = {}) => ({
  type: "channel",
  author: "Some Channel",
  authorId: "UCuAXFkgsw1L7xaCfnd5JJOw",
  channelHandle: "@somechannel",
  subCount: 1234567,
  description: "About this channel",
  authorThumbnails: [
    { url: "https://yt3.ggpht.com/abc=s48-c-k", width: 48, height: 48 },
    { url: "https://yt3.ggpht.com/abc=s176-c-k", width: 176, height: 176 },
  ],
  ...overrides,
});

export const playlist = (overrides = {}) => ({
  type: "playlist",
  title: "A playlist",
  playlistId: "PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf",
  playlistThumbnail: "https://i.ytimg.com/vi/aaaaaaaaaaa/hqdefault.jpg?sqp=x",
  author: "Owner",
  videoCount: 12,
  ...overrides,
});
