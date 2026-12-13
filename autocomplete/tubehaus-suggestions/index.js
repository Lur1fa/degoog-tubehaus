import { connectionFields, readConnection, text, tubehausGet } from "./tubehaus.js";

const TIMEOUT_MS = 5_000;
const MAX_SUGGESTIONS = 10;
const SUGGESTION_MAX_CHARS = 200;

export default class TubeHausSuggestions {
  name = "TubeHaus";
  settingsSchema = connectionFields();

  instanceUrl = "";
  username = "";
  password = "";

  configure(settings) {
    Object.assign(this, readConnection(settings));
  }

  async getSuggestions(query, context) {
    const q = text(query).trim();
    if (!this.instanceUrl || !q) return [];

    const params = new URLSearchParams({ q });
    if (/^[a-z]{2}$/.test(text(context?.lang))) params.set("hl", context.lang);

    const response = await tubehausGet(this, "/api/v1/search/suggestions", params, {
      fetch: context?.fetch ?? fetch,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`${this.name} suggestions: the instance answered HTTP ${response.status}`);

    const data = await response.json();
    const list = Array.isArray(data?.suggestions) ? data.suggestions : [];
    const suggestions = list
      .map((s) => text(s).trim())
      .filter((s) => s && s.length <= SUGGESTION_MAX_CHARS);
    return [...new Set(suggestions)].slice(0, MAX_SUGGESTIONS);
  }
}
