import {
  CHANNEL_ID_RE,
  RESULTS_FIELD,
  channelLink,
  channelRef,
  connectionFields,
  languageCode,
  linkTargets,
  lookup,
  readConnection,
  readJson,
  resultsSetting,
  text,
  toResults,
  toggle,
  tubehausGet,
} from "./tubehaus.js";

const TIME_RANGE_MAP = { hour: "hour", day: "today", week: "week", month: "month", year: "year" };

// Filter words in the query, e.g. "length:long sort:new is:4k" and the TubeHaus search option each sets
const FILTER_WORDS = {
  length: { short: ["duration", "short"], medium: ["duration", "medium"], long: ["duration", "long"] },
  sort: { new: ["sort", "upload_date"], views: ["sort", "view_count"], rating: ["sort", "rating"] },
  type: { video: ["type", "video"], channel: ["type", "channel"], playlist: ["type", "playlist"], all: ["type", "all"] },
  is: {
    live: ["features", "live"],
    hd: ["features", "hd"],
    "4k": ["features", "4k"],
    hdr: ["features", "hdr"],
    "360": ["features", "360"],
    "3d": ["features", "3d"],
    vr180: ["features", "vr180"],
    shorts: ["shorts", "only"],
    creativecommons: ["features", "creative_commons"],
  },
  has: { subtitles: ["features", "subtitles"], location: ["features", "location"] },
};
const FILTER_WORD_RE = /^([a-z]+):(.+)$/;
const LINK_MODES = { "yt:": "youtube", "th:": "tubehaus" };
const TRENDING_KINDS = new Set(["music", "gaming", "news", "movies", "sports"]);

// The channel tab shows: is:shorts, is:live or type:playlist, else the uploads
const channelTab = (search) => {
  if (search.type === "playlist") return "playlists";
  if (search.shorts) return "shorts";
  if (search.features?.split(",").includes("live")) return "streams";
  return "videos";
};

// What YouTube did, from TubeHaus' error answer: degoog's status and our own
const youtubeProblem = (error, httpStatus) => {
  const code = Number(/^YouTube answered (\d{3})$/.exec(error)?.[1]);
  if (code === 429 || error === "YouTube is busy") {
    return { status: "rate_limited", httpStatus: code || httpStatus, says: "YouTube is limiting the TubeHaus server, try again later" };
  }
  if (code === 403) return { status: "blocked", httpStatus: code, says: "YouTube refused the TubeHaus server" };
  if (error.startsWith("No connection to YouTube")) return { status: "network", httpStatus, says: "the TubeHaus server can't reach YouTube" };
  if (error === "YouTube sent something that isn't JSON") {
    return { status: "parse_error", httpStatus, says: "YouTube sent the TubeHaus server something that isn't JSON" };
  }
  return null;
};

// Splits the filter words and the yt: / th: prefixes off a query; unknown words stay in the search text
// list: a list to show instead of searching (is:trending, trending:music, channel:@handle)
export const parseQuery = (query) => {
  const words = text(query).trim().split(/\s+/).filter(Boolean);
  const search = {};
  const features = new Set();
  const rest = [];
  let mode = null;
  let list = null;

  const addWord = (word) => {
    const [, key, value] = FILTER_WORD_RE.exec(word.toLowerCase()) ?? [];
    if (key === "channel") {
      // As written: links and IDs are case-sensitive
      list = { channel: word.slice(word.indexOf(":") + 1) };
      return;
    }
    if ((key === "is" && value === "trending") || (key === "trending" && TRENDING_KINDS.has(value))) {
      list ??= { trending: key === "trending" ? value : "" };
      return;
    }
    const option = lookup(lookup(FILTER_WORDS, key) ?? {}, value);
    if (!option) {
      rest.push(word);
      return;
    }
    const [param, setting] = option;
    if (param === "features") features.add(setting);
    else search[param] = setting;
  };

  words.forEach((word, index) => {
    const lower = word.toLowerCase();
    const prefix = lower.slice(0, 3);
    if (lookup(LINK_MODES, lower)) {
      mode = LINK_MODES[lower];
      return;
    }
    if (index === 0 && lookup(LINK_MODES, prefix)) {
      mode = LINK_MODES[prefix];
      addWord(word.slice(3));
      return;
    }
    addWord(word);
  });

  if (features.size) search.features = [...features].join(",");
  return { text: rest.join(" "), mode, search, ...(list && { list }) };
};

export const type = "videos";

export default class TubeHausEngine {
  isClientExposed = false;
  name = "TubeHaus";
  bangShortcut = "th";

  settingsSchema = [
    ...connectionFields({ publicUrl: true }),
    RESULTS_FIELD,
    {
      key: "channelsAndPlaylists",
      label: "Channels and playlists",
      type: "toggle",
      default: "true",
      description: "Also show channels and playlists that match. type:video, type:channel or type:playlist in a search shows one kind only",
    },
    {
      key: "hideShorts",
      label: "Hide Shorts",
      type: "toggle",
      default: "false",
      description: "Leave YouTube Shorts out of the results",
    },
  ];

  instanceUrl = "";
  publicUrl = "";
  results = "tubehaus";
  username = "";
  password = "";
  channelsAndPlaylists = true;
  hideShorts = false;

  configure(settings) {
    Object.assign(this, readConnection(settings));
    this.results = resultsSetting(settings.results);
    this.channelsAndPlaylists = toggle(settings.channelsAndPlaylists, true);
    this.hideShorts = toggle(settings.hideShorts, false);
  }

  fail(context, message, httpStatus, status = "blocked", cause) {
    return context?.engineError?.(status, message, { httpStatus, engine: this.name, cause }) ?? new Error(message, { cause });
  }

  // A TubeHaus API answer, null if there's none; missing: the answer when TubeHaus says there's no such thing
  async get(context, path, params, { missing } = {}) {
    const hl = languageCode(context?.lang);
    if (hl) params.set("hl", hl);
    if (typeof context?.region === "string" && /^[a-z]{2}$/i.test(context.region)) {
      params.set("region", context.region.toUpperCase());
    }

    const send = context?.fetch ?? fetch;
    const response = await tubehausGet(this, path, params, {
      // The reason can name the Instance URL's host and degoog shows engine errors to everyone; its log prints the cause
      fetch: (url, init) =>
        send(url, init).catch((cause) => {
          throw this.fail(context, `${this.name}: degoog can't reach the Instance URL. The reason is in degoog's log.`, undefined, "network", cause);
        }),
      acceptLanguage: context?.buildAcceptLanguage?.() || "en-US,en;q=0.9",
      fail: (message, httpStatus) => this.fail(context, message, httpStatus),
      showTarget: false,
    });

    if (!response.ok) {
      // TubeHaus' own errors are JSON; another server's (a wrong Instance URL) aren't
      const error = text((await readJson(response, this.name).catch(() => null))?.error);
      if (error && missing !== undefined && response.status === 404) return missing;
      const problem = error && youtubeProblem(error, response.status);
      if (problem) throw this.fail(context, `${this.name}: ${problem.says}.`, problem.httpStatus, problem.status);
    }
    context?.sentinel?.(response, this.name);
    if (!response.ok) return null;
    const data = await readJson(response, this.name, (message, httpStatus) => this.fail(context, message, httpStatus, "parse_error"));
    if (data === null) throw this.wrongAnswer(context);
    return data;
  }

  wrongAnswer(context) {
    return this.fail(context, `${this.name}: the Instance URL answered with JSON that isn't a TubeHaus answer.`, undefined, "parse_error");
  }

  // items: null if there's nothing to show, like a channel that doesn't exist
  format(items, mode, context, onlyShorts = false) {
    if (items !== null && !Array.isArray(items)) throw this.wrongAnswer(context);
    return toResults(items, {
      mode: mode || this.results,
      targets: linkTargets(this),
      sign: context?.signProxyUrl,
      hideShorts: this.hideShorts,
      onlyShorts,
      name: this.name,
    });
  }

  async list(list, search, context) {
    if (list.channel === undefined) {
      return this.get(context, "/api/v1/trending", new URLSearchParams(list.trending ? { type: list.trending } : {}));
    }
    const ref = await this.channelId(list.channel, context);
    const tab = channelTab(search);
    const data = ref && (await this.get(context, `/api/v1/channels/${ref}/${tab}`, new URLSearchParams(), { missing: null }));
    return data && (tab === "playlists" ? data.playlists : data.videos);
  }

  async channelSearch(channel, q, page, context) {
    const ref = await this.channelId(channel, context);
    if (!ref) return null;
    const params = new URLSearchParams({ q, page: String(page) });
    return this.get(context, `/api/v1/channels/${ref}/search`, params, { missing: null });
  }

  // A channel ID or @handle from a handle (its @ can be left out), an ID or a link, resolved exactly: never searched for
  async channelId(value, context) {
    const isHandle = channelRef(value) === null && channelLink(value) === null;
    const input = isHandle ? `@${value}` : value;
    const ref = channelRef(input);
    if (ref) return ref;
    const link = channelLink(input);
    if (!link) return null;
    const data = await this.get(context, "/api/v1/resolveurl", new URLSearchParams({ url: link }), { missing: null });
    const ucid = text(data?.ucid);
    return CHANNEL_ID_RE.test(ucid) ? ucid : null;
  }

  async executeSearch(query, page = 1, timeFilter, context) {
    if (!this.instanceUrl) return [];

    const { text: searchText, mode, search, list } = parseQuery(query);
    // Trending never has Shorts
    const onlyShorts = Boolean(search.shorts) && list?.trending === undefined;
    if (list?.channel !== undefined && searchText) {
      return this.format(await this.channelSearch(list.channel, searchText, page, context), mode, context, onlyShorts);
    }
    if (list) {
      context?.pagination?.({ total: 1 });
      return page > 1 ? [] : this.format(await this.list(list, search, context), mode, context, onlyShorts);
    }
    if (!searchText) return [];

    const params = new URLSearchParams({
      q: searchText,
      page: String(page),
      type: search.type ?? (this.channelsAndPlaylists ? "all" : "video"),
    });
    for (const key of ["duration", "sort", "features"]) {
      if (search[key]) params.set(key, search[key]);
    }

    const date = lookup(TIME_RANGE_MAP, timeFilter);
    if (date) params.set("date", date);

    return this.format(await this.get(context, "/api/v1/search", params), mode, context, onlyShorts);
  }
}
