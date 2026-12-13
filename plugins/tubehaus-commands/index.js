import {
  CHANNEL_ID_RE,
  HANDLE_RE,
  RESULTS_FIELD,
  connectionFields,
  linkTargets,
  readConnection,
  text,
  toResults,
  tubehausGet,
} from "./tubehaus.js";

const TRENDING_KINDS = new Set(["music", "gaming", "news", "movies", "sports"]);
const TIMEOUT_MS = 10_000;
const TITLE_INPUT_MAX = 80;

// A channel ID or @handle from an ID, a handle or a YouTube / TubeHaus channel link
export const channelRef = (input) => {
  const value = text(input).trim();
  if (CHANNEL_ID_RE.test(value) || HANDLE_RE.test(value)) return value;
  let url;
  try {
    url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(value) ? value : `https://${value}`);
  } catch {
    return null;
  }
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

const shorten = (value) => (value.length > TITLE_INPUT_MAX ? `${value.slice(0, TITLE_INPUT_MAX)}…` : value);

export default class TubeHausCommand {
  name = "TubeHaus";
  description = "Trending videos, or a channel's latest uploads, from your TubeHaus instance";
  trigger = "tubehaus";
  aliases = ["tube"];
  searchType = "videos";
  isClientExposed = false;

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
    if (typeof settings.results === "string") this.results = settings.results;
    const region = text(settings.region).trim().toUpperCase();
    this.region = /^[A-Z]{2}$/.test(region) ? region : "";
  }

  init(context) {
    if (typeof context?.fetch === "function") this.httpFetch = context.fetch;
  }

  async isConfigured() {
    return Boolean(this.instanceUrl);
  }

  async get(path, params, context) {
    const lang = text(context?.locale).split(/[-_]/)[0].toLowerCase();
    if (/^[a-z]{2}$/.test(lang)) params.set("hl", lang);
    const response = await tubehausGet(this, path, params, {
      fetch: this.httpFetch ?? fetch,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`${this.name}: the instance answered HTTP ${response.status}`);
    return response.json();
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

  async channel(input, context) {
    const ref = channelRef(input);
    const found = ref ? { ref, name: "" } : await this.findChannel(input, context);
    if (!found) return { title: `No channel found for "${shorten(input)}"`, html: "", results: [], searchType: "videos" };

    const data = await this.get(`/api/v1/channels/${found.ref}/videos`, new URLSearchParams(), context);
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
