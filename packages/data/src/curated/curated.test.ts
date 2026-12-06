import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ChampionSchema, NAMESPACED_ID, type Champion } from "../schema/index.js";
import { POSITION_CATEGORIES, REGION_CATEGORIES } from "./categories.js";
import { parseCuratedTags } from "./load.js";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const ddragon = JSON.parse(read("../../data/ddragon-champions.json")) as {
  champions: { id: string }[];
};
const realIds = ddragon.champions.map((c) => c.id);

const yaml = `
Ahri: { regions: [ionia], positions: [mid] }
Garen: { regions: [demacia], positions: [top] }
Jayce: { regions: [piltover, zaun], positions: [top, mid] }
`;
const ids = ["Ahri", "Garen", "Jayce"];

describe("parseCuratedTags", () => {
  it("turns entries into region: and position: tags", () => {
    expect(parseCuratedTags(yaml, ids)).toEqual({
      Ahri: ["region:ionia", "position:mid"],
      Garen: ["region:demacia", "position:top"],
      Jayce: ["region:piltover", "region:zaun", "position:top", "position:mid"],
    });
  });

  it("fails on a champion id that doesn't exist", () => {
    expect(() => parseCuratedTags(yaml, ["Ahri", "Garen"])).toThrow(/unknown champion ids: Jayce/);
  });

  it("fails when a champion is missing", () => {
    expect(() => parseCuratedTags(yaml, [...ids, "Lux"])).toThrow(/missing champions: Lux/);
  });

  it.each([
    ["an unknown region", "Ahri: { regions: [ionya], positions: [mid] }"],
    ["an unknown position", "Ahri: { regions: [ionia], positions: [middle] }"],
    ["an empty region list", "Ahri: { regions: [], positions: [mid] }"],
    ["a duplicate position", "Ahri: { regions: [ionia], positions: [mid, mid] }"],
    ["an extra field", "Ahri: { regions: [ionia], positions: [mid], tags: [x] }"],
    ["a missing field", "Ahri: { regions: [ionia] }"],
    [
      "a duplicate champion",
      "Ahri: { regions: [ionia], positions: [mid] }\nAhri: { regions: [ionia], positions: [top] }",
    ],
  ])("rejects %s", (_name, text) => {
    expect(() => parseCuratedTags(text, ["Ahri"])).toThrow();
  });
});

describe("curated-tags.yaml", () => {
  const tags = parseCuratedTags(read("../../data/curated-tags.yaml"), realIds);

  it("covers every Data Dragon champion and produces valid tags", () => {
    expect(Object.keys(tags).sort()).toEqual([...realIds].sort());
    for (const list of Object.values(tags)) {
      expect(list.every((tag) => NAMESPACED_ID.test(tag))).toBe(true);
    }
  });

  const champion = (id: string): Champion =>
    ChampionSchema.parse({
      id,
      name: { en: id },
      roles: ["Mage"],
      resource: "Mana",
      attackRange: 550,
      releaseYear: 2011,
      icon: `${id}.png`,
      tags: tags[id],
    });
  const all = Object.keys(tags).map(champion);

  it("gives every category at least one champion", () => {
    for (const category of [...REGION_CATEGORIES, ...POSITION_CATEGORIES]) {
      expect(all.some(category.predicate), category.id).toBe(true);
    }
  });
});

describe("region and position categories", () => {
  const find = (id: string) =>
    [...REGION_CATEGORIES, ...POSITION_CATEGORIES].find((c) => c.id === id)!;
  const garen = ChampionSchema.parse({
    id: "Garen",
    name: { en: "Garen" },
    roles: ["Fighter"],
    resource: "Manaless",
    attackRange: 175,
    releaseYear: 2010,
    icon: "Garen.png",
    tags: ["region:demacia", "position:top"],
  });

  it("match on the champion's tags", () => {
    expect(find("region:demacia").predicate(garen)).toBe(true);
    expect(find("region:noxus").predicate(garen)).toBe(false);
    expect(find("position:top").predicate(garen)).toBe(true);
    expect(find("position:mid").predicate(garen)).toBe(false);
  });

  it("has 14 regions (lore) and 5 positions (attributes), with unique ids", () => {
    const all = [...REGION_CATEGORIES, ...POSITION_CATEGORIES];
    expect([REGION_CATEGORIES.length, POSITION_CATEGORIES.length]).toEqual([14, 5]);
    expect(new Set(all.map((c) => c.id)).size).toBe(all.length);
    expect(REGION_CATEGORIES.every((c) => c.family === "lore")).toBe(true);
    expect(POSITION_CATEGORIES.every((c) => c.family === "attributes")).toBe(true);
    expect(find("region:shadow-isles").labelKey).toBe("category.region.shadow-isles");
  });

  it("has a category for unaffiliated ('runeterra') champions", () => {
    expect(find("region:runeterra").labelKey).toBe("category.region.runeterra");
  });
});
