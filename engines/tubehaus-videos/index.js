const FALLBACK_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36";
const TIME_RANGE_MAP = { hour: "hour", day: "today", week: "week", month: "month", year: "year" };
const LANG_MAP = { en: "en", de: "de", fr: "fr", it: "it", es: "es", pt: "pt", ru: "ru", ja: "ja", zh: "zh" };
const VIDEO_ID_RE = /^[\w-]{11}$/;
const SNIPPET_MAX = 240;
const LOOPBACK_IPV4_RE = /^127(?:\.\d{1,3}){3}$/;

// The API answer comes from another server
const text = (value) => (typeof value === "string" ? value : "");

const lookup = (map, key) => (typeof key === "string" && Object.hasOwn(map, key) ? map[key] : undefined);

// Basic auth is only base64, so send it over HTTPS or to this machine
const canSendLogin = (address) => {
  try {
    const { protocol, hostname } = new URL(address);
    return protocol === "https:" || hostname === "localhost" || hostname === "[::1]" || LOOPBACK_IPV4_RE.test(hostname);
  } catch {
    return false;
  }
};

const redirectTarget = (response, from) => {
  try {
    return new URL(response.headers.get("location"), from).origin;
  } catch {
    return "";
  }
};

export const type = "videos";

export default class TubeHausEngine {
  isClientExposed = false;
  name = "TubeHaus";
  bangShortcut = "th";

  settingsSchema = [
    {
      key: "instanceUrl",
      label: "Instance URL",
      type: "url",
      required: true,
      placeholder: "https://tubehaus.example.com",
      description: "The address degoog uses to search TubeHaus (without trailing slash). Redirects aren't followed, so use the final address. If degoog can't get past the login in front of TubeHaus, use the TubeHaus server itself, e.g. http://tubehaus:3010",
    },
    {
      key: "publicUrl",
      label: "Public URL",
      type: "url",
      required: false,
      placeholder: "https://tubehaus.example.com",
      description: "URL used for the TubeHaus links in your results, if it differs from the Instance URL (without trailing slash). If set, thumbnails come from YouTube's image server through degoog's image proxy, so the Instance URL isn't shown in result pages",
    },
    {
      key: "results",
      label: "Results",
      type: "select",
      options: ["tubehaus", "youtube", "both"],
      description: "Which links to show in search results",
    },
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

  instanceUrl = "";
  publicUrl = "";
  results = "tubehaus";
  username = "";
  password = "";

  configure(settings) {
    if (typeof settings.instanceUrl === "string" && settings.instanceUrl.trim()) {
      this.instanceUrl = settings.instanceUrl.trim().replace(/\/+$/, "");
    }
    this.publicUrl = typeof settings.publicUrl === "string" ? settings.publicUrl.trim().replace(/\/+$/, "") : "";
    if (typeof settings.results === "string") {
      this.results = settings.results;
    }
    this.username = typeof settings.username === "string" ? settings.username : "";
    this.password = typeof settings.password === "string" ? settings.password : "";
  }

  fail(context, message, httpStatus) {
    return context?.engineError?.("blocked", message, { httpStatus, engine: this.name }) ?? new Error(message);
  }

  formatDuration(totalSeconds) {
    const secs = Math.floor(Number(totalSeconds) || 0);
    if (secs <= 0) return "";
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    return h > 0
      ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
      : `${m}:${String(s).padStart(2, "0")}`;
  }

  buildSnippet(item) {
    const meta = [text(item.publishedText), text(item.viewCountText)].filter(Boolean).join(" • ");
    let description = text(item.description).replace(/\s+/g, " ").trim();
    if (description.length > SNIPPET_MAX) description = `${description.slice(0, SNIPPET_MAX)}…`;
    return [meta, description].filter(Boolean).join(" | ");
  }

  async executeSearch(query, page = 1, timeFilter, context) {
    if (!this.instanceUrl) return [];

    let filter = null;
    let cleanQuery = query;

    if (query.startsWith("yt:")) {
      filter = "youtube";
      cleanQuery = query.slice(3).trim();
    }
    if (query.startsWith("th:")) {
      filter = "tubehaus";
      cleanQuery = query.slice(3).trim();
    }
    if (!cleanQuery) return [];

    const resultMode = filter || this.results;

    const params = new URLSearchParams({
      q: cleanQuery,
      page: String(page),
      type: "video",
    });

    const date = lookup(TIME_RANGE_MAP, timeFilter);
    if (date) params.set("date", date);

    const hl = lookup(LANG_MAP, context?.lang);
    if (hl) params.set("hl", hl);

    if (typeof context?.region === "string" && /^[a-z]{2}$/i.test(context.region)) {
      params.set("region", context.region.toUpperCase());
    }

    const headers = {
      "User-Agent": FALLBACK_UA,
      "Accept": "application/json",
      "Accept-Language": context?.buildAcceptLanguage?.() || "en-US,en;q=0.9",
    };
    const useBasicAuth = Boolean(this.username || this.password);
    if (useBasicAuth) {
      if (!canSendLogin(this.instanceUrl)) {
        throw this.fail(
          context,
          `${this.name}: won't send the username and password over plain HTTP. Use an https:// Instance URL, or leave Username / Password empty and use the TubeHaus server's own address (see "Instances behind a login" in the engine README).`,
        );
      }
      const token = Buffer.from(`${this.username}:${this.password}`, "utf8").toString("base64");
      headers["Authorization"] = `Basic ${token}`;
    }

    const url = `${this.instanceUrl}/api/v1/search?${params.toString()}`;
    const doFetch = context?.fetch ?? fetch;
    // Don't follow redirects
    const response = await doFetch(url, { headers, redirect: "manual" });

    if (response.status >= 300 && response.status < 400) {
      const target = redirectTarget(response, url);
      throw this.fail(
        context,
        `${this.name}: the Instance URL redirects${target ? ` to ${target}` : ""} (HTTP ${response.status}). Set the Instance URL to the address it redirects to.`,
        response.status,
      );
    }

    context?.sentinel?.(response, this.name);
    if (!response.ok) return [];

    const data = await response.json();
    if (!Array.isArray(data)) return [];

    const linkBase = this.publicUrl || this.instanceUrl;
    // Only load thumbnails from the Instance URL when it's also the address in the links
    const thumbnailsFromInstance = !useBasicAuth && linkBase === this.instanceUrl;

    const results = [];

    for (const item of data) {
      if (!item || typeof item !== "object" || item.type !== "video") continue;
      const videoId = text(item.videoId);
      if (!VIDEO_ID_RE.test(videoId)) continue;

      const tubehausUrl = `${linkBase}/watch?v=${videoId}`;
      const youtubeUrl = `https://www.youtube.com/watch?v=${videoId}`;

      // Build the thumbnail from the video ID instead of the API's absolute URLs
      const thumbnailSrc = thumbnailsFromInstance
        ? `${this.instanceUrl}/vi/${videoId}/mqdefault.jpg`
        : `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;
      const thumbnail = context?.signProxyUrl ? context.signProxyUrl(thumbnailSrc) : thumbnailSrc;

      const duration = item.liveNow === true ? "LIVE" : this.formatDuration(item.lengthSeconds);
      const channelName = text(item.author).trim();

      const baseResult = {
        title: text(item.title).trim() || videoId,
        snippet: this.buildSnippet(item),
        ...(thumbnail && { thumbnail }),
        ...(duration && { duration }),
      };

      if (resultMode === "tubehaus" || resultMode === "both") {
        results.push({
          ...baseResult,
          url: tubehausUrl,
          source: channelName ? `${channelName} / ${this.name}` : this.name,
        });
      }

      if (resultMode === "youtube" || resultMode === "both") {
        results.push({
          ...baseResult,
          url: youtubeUrl,
          source: channelName ? `${channelName} / YouTube` : "YouTube",
        });
      }
    }

    return results;
  }
}
