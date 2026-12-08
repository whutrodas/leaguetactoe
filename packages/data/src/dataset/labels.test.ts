import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadGameData } from "./load.js";

/**
 * Every category the game can show needs an English label in the web app, or a
 * grid header would show a raw key. A new player or skin line from the data
 * refresh fails here until its label is added to `apps/web/src/i18n/en.json`.
 */
describe("category labels", () => {
  it("has an English label for every category label key", () => {
    const path = new URL("../../../../apps/web/src/i18n/en.json", import.meta.url);
    const en = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
    const lookup = (key: string) =>
      key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], en);
    const missing = loadGameData()
      .categories.map((category) => category.labelKey)
      .filter((key) => typeof lookup(key) !== "string");
    expect(missing).toEqual([]);
  });
});
