import { connectionFields, languageCode, readConnection, readJson, text, tubehausGet } from "./tubehaus.js";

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
    const hl = languageCode(context?.lang);
    if (hl) params.set("hl", hl);

    const response = await tubehausGet(this, "/api/v1/search/suggestions", params, {
      fetch: context?.fetch ?? fetch,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`${this.name} suggestions: the instance answered HTTP ${response.status}`);

    const data = await readJson(response, `${this.name} suggestions`);
    const list = Array.isArray(data?.suggestions) ? data.suggestions : [];
    const suggestions = list
      .map((s) => text(s).trim())
      .filter((s) => s && s.length <= SUGGESTION_MAX_CHARS);
    return [...new Set(suggestions)].slice(0, MAX_SUGGESTIONS);
  }
}
