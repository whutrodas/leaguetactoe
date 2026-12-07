import { describe, expect, it } from "vitest";
import { CATEGORY_FAMILIES } from "@leaguetactoe/shared";
import { toClientChampions } from "./client.js";
import { loadGameData } from "./load.js";

describe("loadGameData", () => {
  const data = loadGameData();

  it("builds every champion with tags and every category", () => {
    expect(data.champions.length).toBeGreaterThan(150);
    expect(data.version).toMatch(/^\d+\.\d+/);
    expect(data.champions.every((c) => c.tags.length > 0)).toBe(true);
    const families = new Set(data.categories.map((c) => c.family));
    expect([...families].sort()).toEqual([...CATEGORY_FAMILIES].sort());
  });

  it("has unique category ids and leaves out the release-year categories until #72", () => {
    const ids = data.categories.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.some((id) => id.startsWith("year:"))).toBe(false);
  });

  it("gives every category at least one champion", () => {
    const empty = data.categories.filter((c) => !data.champions.some(c.predicate));
    expect(empty.map((c) => c.id)).toEqual([]);
  });

  it("fails clearly on a missing file", () => {
    expect(() => loadGameData("C:/does/not/exist")).toThrow();
  });
});

describe("toClientChampions", () => {
  const data = loadGameData();
  const list = toClientChampions(data.version, data.champions);

  it("has one entry per champion with only id, name and icon", () => {
    expect(list.champions).toHaveLength(data.champions.length);
    for (const champion of list.champions) {
      expect(Object.keys(champion).sort()).toEqual(["icon", "id", "name"]);
    }
  });

  it("leaks no category membership: no tags, years or category ids anywhere", () => {
    const json = JSON.stringify(list);
    expect(json).not.toContain("tags");
    expect(json).not.toContain("releaseYear");
    expect(json).not.toContain("region:");
    expect(json).not.toContain("skin:");
    expect(json).not.toContain("kit:");
    expect(json).not.toContain("pro:");
    for (const category of data.categories) expect(json).not.toContain(`"${category.id}"`);
  });
});
