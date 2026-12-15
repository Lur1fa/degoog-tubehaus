// Shared by the TubeHaus engine, bang command and search suggestions
// degoog installs each of those folders on its own, so each keeps a copy: edit lib/tubehaus.js, then run scripts/sync-lib.sh

export const USER_AGENT = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36";
export const VIDEO_ID_RE = /^[\w-]{11}$/;
export const CHANNEL_ID_RE = /^UC[\w-]{22}$/;
export const PLAYLIST_ID_RE = /^[\w-]{10,64}$/;
export const HANDLE_RE = /^@[\w.-]{3,30}$/;

const SCHEME_RE = /^[a-z][a-z\d+.-]*:\/\//i;
// A link without https://, e.g. youtube.com/c/Name: a host with a dot, then a path
const BARE_LINK_RE = /^[\w-]+(?:\.[\w-]+)+(?::\d+)?\//;
const ANY_HANDLE_RE = /^@[^\s/?#]+$/u;
const PLAYLIST_THUMB_RE = /^https:\/\/i\.ytimg\.com\/vi\/([\w-]{11})\//;
const AVATAR_HOSTS = new Set(["yt3.ggpht.com", "yt3.googleusercontent.com"]);
const SNIPPET_MAX = 240;
const RECENT_SECONDS = 7 * 86400;
const COMPACT = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

// The API answer comes from another server
export const text = (value) => (typeof value === "string" ? value : "");

export const lookup = (map, key) => (typeof key === "string" && Object.hasOwn(map, key) ? map[key] : undefined);

export const toggle = (value, fallback) => {
  if (value === true || value === "true") return true;
  if (value === false || value === "false") return false;
  return fallback;
};

export const cleanUrl = (value) => text(value).trim().replace(/\/+$/, "");

// YouTube's language (TubeHaus' ?hl=) from degoog's "de", "fil" or "pt-BR"
export const languageCode = (value) => {
  const code = text(value).split(/[-_]/)[0].toLowerCase();
  return /^[a-z]{2,3}$/.test(code) ? code : "";
};

const joinParts = (parts, separator) => parts.filter(Boolean).join(separator);

const clip = (value) => {
  const flat = text(value).replace(/\s+/g, " ").trim();
  return flat.length > SNIPPET_MAX ? `${flat.slice(0, SNIPPET_MAX)}…` : flat;
};

export const RESULTS_FIELD = {
  key: "results",
  label: "Results",
  type: "select",
  options: ["tubehaus", "youtube", "both"],
  description: "Which links to show in search results",
};

// Any other value would show no results at all
export const resultsSetting = (value) => (RESULTS_FIELD.options.includes(value) ? value : "tubehaus");

export const connectionFields = ({ publicUrl = false } = {}) => [
  {
    key: "instanceUrl",
    label: "Instance URL",
    type: "url",
    required: true,
    placeholder: "https://tubehaus.example.com",
    description: "The address degoog uses to reach TubeHaus (without trailing slash). Redirects aren't followed, so use the final address. If degoog can't get past the login in front of TubeHaus, use the TubeHaus server itself, e.g. http://tubehaus:3010",
  },
  ...(publicUrl
    ? [{
        key: "publicUrl",
        label: "Public URL",
        type: "url",
        required: false,
        placeholder: "https://tubehaus.example.com",
        description: "URL used for the TubeHaus links in your results, if it differs from the Instance URL (without trailing slash). If set, pictures come from YouTube's image servers through degoog's image proxy, so the Instance URL isn't shown in result pages",
      }]
    : []),
  {
    key: "username",
    label: "Username",
    type: "text",
    required: false,
    placeholder: "me",
    description: "Only needed for a login: HTTP basic auth in front of TubeHaus, or a TubeHaus account. Needs an https:// Instance URL",
  },
  {
    key: "password",
    label: "Password",
    type: "password",
    secret: true,
    required: false,
    description: "Only needed for a login: HTTP basic auth in front of TubeHaus, or a TubeHaus account. Needs an https:// Instance URL",
  },
];

export const readConnection = (settings) => ({
  instanceUrl: cleanUrl(settings.instanceUrl),
  publicUrl: cleanUrl(settings.publicUrl),
  username: text(settings.username),
  password: text(settings.password),
});

// Basic auth is only base64, so send it over HTTPS only: even a request to localhost goes through degoog's
// outgoing proxies if it has any and they would see it
export const canSendLogin = (address) => {
  try {
    return new URL(address).protocol === "https:";
  } catch {
    return false;
  }
};

const urlProblem = (address) => {
  let url;
  try {
    url = new URL(address);
  } catch {
    return "isn't a valid address";
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return "must start with http:// or https://";
  if (url.username || url.password) return "can't contain a username or password: put them in Username / Password";
  return "";
};

const redirectTarget = (response, from) => {
  try {
    return new URL(response.headers.get("location"), from).origin;
  } catch {
    return "";
  }
};

const plainError = (message) => new Error(message);

// One GET to the TubeHaus API. Don't follow redirects; the login goes only to https://
// showTarget: false when everyone sees the errors
export const tubehausGet = async (config, path, params, { fetch, signal, acceptLanguage, fail = plainError, showTarget = true } = {}) => {
  const name = config.name || "TubeHaus";
  for (const [label, address] of [["Instance URL", config.instanceUrl], ["Public URL", config.publicUrl]]) {
    const problem = address ? urlProblem(address) : "";
    if (problem) throw fail(`${name}: the ${label} ${problem}.`);
  }
  const headers = { "User-Agent": USER_AGENT, Accept: "application/json" };
  if (acceptLanguage) headers["Accept-Language"] = acceptLanguage;
  if (config.username || config.password) {
    if (!canSendLogin(config.instanceUrl)) {
      throw fail(`${name}: won't send the username and password over plain HTTP. Use an https:// Instance URL, or leave Username / Password empty and use the TubeHaus server's own address (see "Instances behind a login" in the TubeHaus Videos README).`);
    }
    headers.Authorization = `Basic ${Buffer.from(`${config.username}:${config.password}`, "utf8").toString("base64")}`;
  }

  const query = params ? String(params) : "";
  const url = `${config.instanceUrl}${path}${query ? `?${query}` : ""}`;
  const response = await fetch(url, { headers, redirect: "manual", ...(signal && { signal }) });

  if (response.status >= 300 && response.status < 400) {
    const target = showTarget ? redirectTarget(response, url) : "";
    throw fail(
      `${name}: the Instance URL redirects${target ? ` to ${target}` : ""} (HTTP ${response.status}). Set the Instance URL to the address it redirects to.`,
      response.status,
    );
  }
  return response;
};

export const readJson = async (response, name, fail = plainError) => {
  const body = await response.text();
  try {
    return JSON.parse(body);
  } catch {
    const page = /^\s*</.test(body) ? " but with a web page: is a login page in front of TubeHaus?" : ".";
    throw fail(`${name}: the Instance URL didn't answer with JSON${page}`, response.status);
  }
};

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

// Only load pictures from the Instance URL when it's also the address in the links
export const linkTargets = ({ instanceUrl, publicUrl, username, password }) => {
  const linkBase = publicUrl || instanceUrl;
  const fromInstance = !(username || password) && linkBase === instanceUrl;
  return { linkBase, pictures: fromInstance ? instanceUrl : "" };
};

const videoThumbnail = (targets, videoId) =>
  targets.pictures
    ? `${targets.pictures}/vi/${videoId}/mqdefault.jpg`
    : `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;

// A channel's picture is the one address taken from the answer
const channelPicture = (targets, thumbnails) => {
  const list = Array.isArray(thumbnails) ? thumbnails : [];
  const pick = list.find((t) => t?.width === 176) ?? list[list.length - 1];
  let url;
  try {
    url = new URL(text(pick?.url));
  } catch {
    return "";
  }
  if (url.protocol !== "https:" || !AVATAR_HOSTS.has(url.hostname) || url.port || url.username || url.password) return "";
  if (targets.pictures && url.hostname === "yt3.ggpht.com" && !url.search) return `${targets.pictures}/ggpht${url.pathname}`;
  return url.href;
};

export const formatDuration = (totalSeconds) => {
  const secs = Math.floor(Number(totalSeconds) || 0);
  if (secs <= 0) return "";
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
    : `${m}:${String(s).padStart(2, "0")}`;
};

// Upload day for videos from the last week only
export const recentDay = (published, now = Date.now()) => {
  const secs = Number(published);
  if (!Number.isFinite(secs) || secs <= 0) return undefined;
  const age = now / 1000 - secs;
  if (age < 0 || age >= RECENT_SECONDS) return undefined;
  return new Date(secs * 1000).toISOString().slice(0, 10);
};

const videoEntry = (item, targets, opts) => {
  const videoId = text(item.videoId);
  if (!VIDEO_ID_RE.test(videoId)) return null;
  // Videos from YouTube's own suggestion rows ("People also watched"...), which TubeHaus marks
  if (text(item.section)) return null;
  if (opts.hideShorts && item.short === true) return null;

  const duration = item.liveNow === true ? "LIVE" : item.isUpcoming === true ? "Upcoming" : formatDuration(item.lengthSeconds);
  const publishedAt = recentDay(item.published, opts.now);
  return {
    title: text(item.title).trim() || videoId,
    snippet: joinParts([joinParts([text(item.publishedText), text(item.viewCountText)], " • "), clip(item.description)], " | "),
    thumbnail: videoThumbnail(targets, videoId),
    ...(duration && { duration }),
    ...(publishedAt && { publishedAt }),
    owner: text(item.author).trim(),
    links: {
      tubehaus: `${targets.linkBase}/watch?v=${videoId}`,
      youtube: item.short === true ? `https://www.youtube.com/shorts/${videoId}` : `https://www.youtube.com/watch?v=${videoId}`,
    },
  };
};

const channelEntry = (item, targets) => {
  const channelId = text(item.authorId);
  if (!CHANNEL_ID_RE.test(channelId)) return null;
  const handle = text(item.channelHandle).trim();
  const subscribers = Number(item.subCount) > 0 ? `${COMPACT.format(Number(item.subCount))} subscribers` : "";
  return {
    title: text(item.author).trim() || handle || channelId,
    snippet: joinParts([joinParts([handle, subscribers], " • "), clip(item.description)], " | "),
    thumbnail: channelPicture(targets, item.authorThumbnails),
    duration: "Channel",
    owner: "",
    links: {
      tubehaus: `${targets.linkBase}/channel/${channelId}`,
      youtube: `https://www.youtube.com/channel/${channelId}`,
    },
  };
};

const playlistEntry = (item, targets) => {
  const playlistId = text(item.playlistId);
  if (!PLAYLIST_ID_RE.test(playlistId)) return null;
  const firstVideo = PLAYLIST_THUMB_RE.exec(text(item.playlistThumbnail))?.[1];
  const count = Math.floor(Number(item.videoCount) || 0);
  return {
    title: text(item.title).trim() || playlistId,
    snippet: count > 0 ? `${count} video${count === 1 ? "" : "s"}` : "",
    thumbnail: firstVideo ? videoThumbnail(targets, firstVideo) : "",
    duration: "Playlist",
    owner: text(item.author).trim(),
    links: {
      tubehaus: `${targets.linkBase}/playlist?list=${playlistId}`,
      youtube: `https://www.youtube.com/playlist?list=${playlistId}`,
    },
  };
};

const ENTRY_BUILDERS = { video: videoEntry, channel: channelEntry, playlist: playlistEntry };

// TubeHaus API items (videos, channels, playlists) -> degoog results, one per link with mode "both"
// onlyShorts: only Shorts, even with hideShorts
export const toResults = (items, { mode, targets, sign, hideShorts = false, onlyShorts = false, name = "TubeHaus", now = Date.now() }) => {
  const results = [];
  if (!Array.isArray(items)) return results;

  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    if (onlyShorts && item.short !== true) continue;
    const build = lookup(ENTRY_BUILDERS, item.type);
    const entry = build?.(item, targets, { hideShorts: hideShorts && !onlyShorts, now });
    if (!entry) continue;

    const { links, owner, thumbnail, ...base } = entry;
    if (thumbnail) base.thumbnail = sign ? sign(thumbnail) : thumbnail;

    if (mode === "tubehaus" || mode === "both") {
      results.push({ ...base, url: links.tubehaus, source: owner ? `${owner} / ${name}` : name });
    }
    if (mode === "youtube" || mode === "both") {
      results.push({ ...base, url: links.youtube, source: owner ? `${owner} / YouTube` : "YouTube" });
    }
  }
  return results;
};
