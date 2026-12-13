import {
  CHANNEL_ID_RE,
  HANDLE_RE,
  RESULTS_FIELD,
  connectionFields,
  languageCode,
  linkTargets,
  readConnection,
  readJson,
  resultsSetting,
  text,
  toResults,
  tubehausGet,
} from "./tubehaus.js";

const TRENDING_KINDS = new Set(["music", "gaming", "news", "movies", "sports"]);
const TIMEOUT_MS = 10_000;
const TITLE_INPUT_MAX = 80;
const SCHEME_RE = /^[a-z][a-z\d+.-]*:\/\//i;
// A link without https://, e.g. youtube.com/c/Name: a host with a dot, then a path
const BARE_LINK_RE = /^[\w-]+(?:\.[\w-]+)+(?::\d+)?\//;
const ANY_HANDLE_RE = /^@[^\s/?#]+$/u;

const asUrl = (value) => {
  try {
    return new URL(SCHEME_RE.test(value) ? value : `https://${value}`);
  } catch {
    return null;
  }
};

// A channel ID or @handle from an ID, a handle or a YouTube / TubeHaus channel link
export const channelRef = (input) => {
  const value = text(input).trim();
  if (CHANNEL_ID_RE.test(value) || HANDLE_RE.test(value)) return value;
  const url = asUrl(value);
  if (!url) return null;
  const [first = "", second = ""] = url.pathname.split("/").filter(Boolean);
  if (first === "channel" && CHANNEL_ID_RE.test(second)) return second;
  let handle;
  try {
    handle = decodeURIComponent(first);
  } catch {
    return null;
  }
  return HANDLE_RE.test(handle) ? handle : null;
};

// For what channelRef can't read: null for a channel's name (searched for), else the YouTube address for TubeHaus'
// /api/v1/resolveurl of a /c/ or /user/ link or a handle in another script; "" for a link to something else
export const channelLink = (input) => {
  const value = text(input).trim();
  if (ANY_HANDLE_RE.test(value)) return `https://www.youtube.com/@${encodeURIComponent(value.slice(1))}`;
  if (!SCHEME_RE.test(value) && !BARE_LINK_RE.test(value)) return null;
  const url = asUrl(value);
  if (!url || (url.protocol !== "https:" && url.protocol !== "http:")) return "";
  const [first = "", second = ""] = url.pathname.split("/").filter(Boolean);
  if ((first === "c" || first === "user") && second) return `https://www.youtube.com/${first}/${second}`;
  if (/^@./.test(first)) return `https://www.youtube.com/${first}`;
  return "";
};

const shorten = (value) => (value.length > TITLE_INPUT_MAX ? `${value.slice(0, TITLE_INPUT_MAX)}…` : value);

export default class TubeHausCommand {
  name = "TubeHaus";
  description = "Trending videos, or a channel's latest uploads, from your TubeHaus instance";
  trigger = "tubehaus";
  aliases = ["tube"];
  searchType = "videos";
  isClientExposed = false;
  respectRateLimiting = true;

  settingsSchema = [
    ...connectionFields({ publicUrl: true }),
    RESULTS_FIELD,
    {
      key: "region",
      label: "Region",
      type: "text",
      required: false,
      placeholder: "US",
      description: "Two-letter country code for the trending list. Empty: TubeHaus' default",
    },
  ];

  instanceUrl = "";
  publicUrl = "";
  results = "tubehaus";
  region = "";
  username = "";
  password = "";
  httpFetch = undefined;

  configure(settings) {
    Object.assign(this, readConnection(settings));
    this.results = resultsSetting(settings.results);
    const region = text(settings.region).trim().toUpperCase();
    this.region = /^[A-Z]{2}$/.test(region) ? region : "";
  }

  init(context) {
    if (typeof context?.fetch === "function") this.httpFetch = context.fetch;
  }

  async isConfigured() {
    return Boolean(this.instanceUrl);
  }

  // missing: the answer when TubeHaus says there's no such thing (its 404 with an error in JSON)
  async get(path, params, context, { missing } = {}) {
    const hl = languageCode(context?.locale);
    if (hl) params.set("hl", hl);
    const response = await tubehausGet(this, path, params, {
      fetch: this.httpFetch ?? fetch,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status === 404 && missing !== undefined) {
      // Another server's 404 (a wrong Instance URL) is still a problem
      const body = await readJson(response, this.name).catch(() => null);
      if (typeof body?.error === "string") return missing;
    }
    if (!response.ok) throw new Error(`${this.name}: the instance answered HTTP ${response.status}`);
    return readJson(response, this.name);
  }

  // Plain https:// thumbnails: degoog drops other addresses from command results and proxies these itself
  page(title, items) {
    return {
      title,
      html: "",
      results: toResults(items, { mode: this.results, targets: linkTargets(this), name: this.name }),
      searchType: "videos",
      totalPages: 1,
    };
  }

  async trending(kind, context) {
    const params = new URLSearchParams();
    if (TRENDING_KINDS.has(kind)) params.set("type", kind);
    if (this.region) params.set("region", this.region);
    const items = await this.get("/api/v1/trending", params, context);
    return this.page(TRENDING_KINDS.has(kind) ? `Trending ${kind} on TubeHaus` : "Trending on TubeHaus", items);
  }

  async findChannel(name, context) {
    const items = await this.get("/api/v1/search", new URLSearchParams({ q: name, type: "channel" }), context);
    const channel = (Array.isArray(items) ? items : []).find(
      (item) => item?.type === "channel" && CHANNEL_ID_RE.test(text(item.authorId)),
    );
    return channel ? { ref: channel.authorId, name: text(channel.author).trim() } : null;
  }

  notFound(input) {
    return { title: `No channel found for "${shorten(input)}"`, html: "", results: [], searchType: "videos" };
  }

  // A link is resolved exactly, never searched for: the first channel a search finds may be another one
  async locate(input, context) {
    const ref = channelRef(input);
    if (ref) return { ref, name: "" };
    const link = channelLink(input);
    if (link === null) return this.findChannel(input, context);
    if (!link) return null;
    const data = await this.get("/api/v1/resolveurl", new URLSearchParams({ url: link }), context, { missing: null });
    const ucid = text(data?.ucid);
    return CHANNEL_ID_RE.test(ucid) ? { ref: ucid, name: "" } : null;
  }

  async channel(input, context) {
    const found = await this.locate(input, context);
    if (!found) return this.notFound(input);

    const data = await this.get(`/api/v1/channels/${found.ref}/videos`, new URLSearchParams(), context, { missing: null });
    if (!data) return this.notFound(input);
    const videos = Array.isArray(data?.videos) ? data.videos : [];
    const name = found.name || text(videos[0]?.author).trim() || found.ref;
    return this.page(`Latest from ${name}`, videos);
  }

  async execute(args, context) {
    if (!this.instanceUrl) {
      return { title: "TubeHaus: set the Instance URL in this command's settings first", html: "", results: [], searchType: "videos" };
    }
    const input = text(args).trim();
    const [first = "", second = ""] = input.toLowerCase().split(/\s+/);
    try {
      // "trending" first: the trending list (a channel called that: use its @handle or link)
      if (!input || first === "trending") return await this.trending(second, context);
      return await this.channel(input, context);
    } catch (err) {
      // The reason only for whoever has unlocked degoog's settings; degoog logs it for everyone else
      if (context?.authenticated === true) {
        return { title: err instanceof Error ? err.message : String(err), html: "", results: [], searchType: "videos" };
      }
      throw err;
    }
  }
}
