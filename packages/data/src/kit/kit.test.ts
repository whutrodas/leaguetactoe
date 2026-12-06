import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ChampionSchema, NAMESPACED_ID, type Champion } from "../schema/index.js";
import { KIT_CATEGORIES } from "./categories.js";
import { parseKitTags } from "./load.js";
import { KIT_TAGS } from "./schema.js";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const ddragon = JSON.parse(read("../../data/ddragon-champions.json")) as {
  champions: { id: string }[];
};
const realIds = ddragon.champions.map((c) => c.id);

describe("parseKitTags", () => {
  const ids = ["Ezreal", "Lux", "Soraka"];

  it("turns entries into kit: tags and allows champions without an entry", () => {
    expect(parseKitTags("Ezreal: [blink, global-ult]\nLux: [shield]", ids)).toEqual({
      Ezreal: ["kit:blink", "kit:global-ult"],
      Lux: ["kit:shield"],
    });
  });

  it("accepts an empty file", () => {
    expect(parseKitTags("", ids)).toEqual({});
  });

  it("fails on a champion id that doesn't exist", () => {
    expect(() => parseKitTags("Ezrael: [blink]", ids)).toThrow(/unknown champion ids: Ezrael/);
  });

  it.each([
    ["an unknown tag", "Ezreal: [teleport]"],
    ["an empty tag list", "Ezreal: []"],
    ["a duplicate tag", "Ezreal: [blink, blink]"],
    ["a string instead of a list", "Ezreal: blink"],
    ["a duplicate champion", "Ezreal: [blink]\nEzreal: [dash-leap]"],
  ])("rejects %s", (_name, text) => {
    expect(() => parseKitTags(text, ids)).toThrow();
  });
});

describe("kit-tags.yaml", () => {
  const tags = parseKitTags(read("../../data/kit-tags.yaml"), realIds);

  it("only names real champions and produces valid tags", () => {
    expect(Object.keys(tags).length).toBeGreaterThan(0);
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
      tags: tags[id] ?? [],
    });
  const all = realIds.map(champion);

  it("gives every kit category at least three champions", () => {
    for (const category of KIT_CATEGORIES) {
      expect(all.filter(category.predicate).length, category.id).toBeGreaterThanOrEqual(3);
    }
  });

  it("tags a few well-known champions", () => {
    expect(tags.Ezreal).toContain("kit:blink");
    expect(tags.Ashe).toContain("kit:global-ult");
    expect(tags.Nocturne).toContain("kit:global-ult");
    expect(tags.Soraka).toEqual(expect.arrayContaining(["kit:heal", "kit:global-ult"]));
    expect(tags.Twitch).toContain("kit:stealth");
    expect(tags.Zed).toContain("kit:untargetable");
    expect(tags.Zilean).toEqual(["kit:revive"]);
    expect(tags.Anivia).toContain("kit:revive");
    expect(tags.Akshan).toContain("kit:revive");
    expect(tags.Aatrox).not.toContain("kit:revive");
    expect(tags.Sion).toContain("kit:revive");
    expect(tags.Kayn).toContain("kit:untargetable");
    expect(tags.Galio).not.toContain("kit:global-ult");
    expect(tags.Pantheon).not.toContain("kit:global-ult");
    expect(tags.Sivir).toBeUndefined();
    expect(tags.Braum).not.toContain("kit:shield");
    expect(tags.Morgana).toContain("kit:shield");
    expect(tags.Thresh).not.toContain("kit:dash-leap");
    expect(tags.Darius).toContain("kit:dash-leap");
    expect(tags.Zed).not.toContain("kit:dash-leap");
    expect(tags.Morgana).not.toContain("kit:heal");
    expect(tags.Garen).not.toContain("kit:heal");
    expect(tags.Pyke).toEqual(["kit:dash-leap", "kit:blink", "kit:stealth", "kit:heal"]);
    expect(tags.Viego).toContain("kit:stealth");
    expect(tags.Lissandra).toContain("kit:blink");
  });
});

describe("kit categories", () => {
  it("has one kit-family category per tag, with unique ids", () => {
    expect(KIT_CATEGORIES.map((c) => c.id)).toEqual(KIT_TAGS.map((tag) => `kit:${tag}`));
    expect(KIT_CATEGORIES.every((c) => c.family === "kit")).toBe(true);
    expect(KIT_CATEGORIES[0]?.labelKey).toBe("category.kit.dash-leap");
  });

  it("match on the champion's tags", () => {
    const ezreal = ChampionSchema.parse({
      id: "Ezreal",
      name: { en: "Ezreal" },
      roles: ["Marksman"],
      resource: "Mana",
      attackRange: 550,
      releaseYear: 2010,
      icon: "Ezreal.png",
      tags: ["kit:blink"],
    });
    const find = (id: string) => KIT_CATEGORIES.find((c) => c.id === id)!;
    expect(find("kit:blink").predicate(ezreal)).toBe(true);
    expect(find("kit:dash-leap").predicate(ezreal)).toBe(false);
  });
});
