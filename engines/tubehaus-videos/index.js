const FALLBACK_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36";
const TIME_RANGE_MAP = { hour: "hour", day: "today", week: "week", month: "month", year: "year" };
const LANG_MAP = { en: "en", de: "de", fr: "fr", it: "it", es: "es", pt: "pt", ru: "ru", ja: "ja", zh: "zh" };
const VIDEO_ID_RE = /^[\w-]{11}$/;
const SNIPPET_MAX = 240;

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
      description: "The address degoog uses to search TubeHaus (without trailing slash). If degoog can't get past the login in front of TubeHaus, use the TubeHaus server itself, e.g. http://tubehaus:3010",
    },
    {
      key: "publicUrl",
      label: "Public URL",
      type: "url",
      required: false,
      placeholder: "https://tubehaus.example.com",
      description: "URL used for the TubeHaus links in your results, if it differs from the Instance URL (without trailing slash)",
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
      description: "Only needed for a login: HTTP basic auth in front of TubeHaus, or a TubeHaus account",
    },
    {
      key: "password",
      label: "Password",
      type: "password",
      secret: true,
      required: false,
      description: "Only needed for a login: HTTP basic auth in front of TubeHaus, or a TubeHaus account",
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
    const meta = [item.publishedText, item.viewCountText].filter(Boolean).join(" • ");
    let description = (item.description || "").replace(/\s+/g, " ").trim();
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

    if (timeFilter && TIME_RANGE_MAP[timeFilter]) {
      params.set("date", TIME_RANGE_MAP[timeFilter]);
    }

    if (context?.lang && LANG_MAP[context.lang]) {
      params.set("hl", LANG_MAP[context.lang]);
    }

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
      const token = Buffer.from(`${this.username}:${this.password}`, "utf8").toString("base64");
      headers["Authorization"] = `Basic ${token}`;
    }

    const url = `${this.instanceUrl}/api/v1/search?${params.toString()}`;
    const doFetch = context?.fetch ?? fetch;
    const response = await doFetch(url, { headers });

    context?.sentinel?.(response, this.name);
    if (!response.ok) return [];

    const data = await response.json();
    if (!Array.isArray(data)) return [];

    const results = [];

    for (const item of data) {
      if (!item || item.type !== "video" || !VIDEO_ID_RE.test(item.videoId || "")) continue;

      const videoId = item.videoId;
      const tubehausUrl = `${this.publicUrl || this.instanceUrl}/watch?v=${videoId}`;
      const youtubeUrl = `https://www.youtube.com/watch?v=${videoId}`;

      // Build the thumbnail from the configured instance URL instead of the API's absolute URLs.
      // Behind basic auth the image proxy can't log in, so fall back to YouTube's image host.
      const thumbnailSrc = useBasicAuth
        ? `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`
        : `${this.instanceUrl}/vi/${videoId}/mqdefault.jpg`;
      const thumbnail = context?.signProxyUrl ? context.signProxyUrl(thumbnailSrc) : thumbnailSrc;

      const duration = item.liveNow ? "LIVE" : this.formatDuration(item.lengthSeconds);
      const channelName = (item.author || "").trim();

      const baseResult = {
        title: item.title || videoId,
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
