import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const COPIES = [
  "engines/tubehaus-videos/tubehaus.js",
  "plugins/tubehaus-commands/tubehaus.js",
  "autocomplete/tubehaus-suggestions/tubehaus.js",
];

describe("copies of lib/tubehaus.js", () => {
  test.each(COPIES)("%s matches lib/tubehaus.js (run scripts/sync-lib.sh)", async (copy) => {
    const lib = await readFile(new URL("lib/tubehaus.js", root), "utf8");
    expect(await readFile(new URL(copy, root), "utf8")).toBe(lib);
  });
});
