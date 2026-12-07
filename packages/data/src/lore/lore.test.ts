import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ChampionSchema, NAMESPACED_ID, type Champion } from "../schema/index.js";
import { LORE_CATEGORIES } from "./categories.js";
import { parseLoreTags } from "./load.js";
import { LORE_TAGS } from "./schema.js";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const realIds = (
  JSON.parse(read("../../data/ddragon-champions.json")) as { champions: { id: string }[] }
).champions.map((c) => c.id);

describe("parseLoreTags", () => {
  const ids = ["Teemo", "Aatrox", "Lux"];

  it("turns entries into lore: tags and allows champions without an entry", () => {
    expect(parseLoreTags("Teemo: [yordle]\nAatrox: [darkin]", ids)).toEqual({
      Teemo: ["lore:yordle"],
      Aatrox: ["lore:darkin"],
    });
  });

  it("fails on a champion id that doesn't exist", () => {
    expect(() => parseLoreTags("Tiimo: [yordle]", ids)).toThrow(/unknown champion ids: Tiimo/);
  });

  it.each([
    ["an unknown tag", "Teemo: [elf]"],
    ["an empty tag list", "Teemo: []"],
    ["a duplicate tag", "Teemo: [yordle, yordle]"],
    ["a duplicate champion", "Teemo: [yordle]\nTeemo: [dragon]"],
  ])("rejects %s", (_name, text) => {
    expect(() => parseLoreTags(text, ids)).toThrow();
  });
});

describe("lore-tags.yaml", () => {
  const tags = parseLoreTags(read("../../data/lore-tags.yaml"), realIds);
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

  it("produces valid tags", () => {
    for (const list of Object.values(tags)) {
      expect(list.every((tag) => NAMESPACED_ID.test(tag))).toBe(true);
    }
  });

  it("gives every lore category at least three champions", () => {
    for (const category of LORE_CATEGORIES) {
      expect(all.filter(category.predicate).length, category.id).toBeGreaterThanOrEqual(3);
    }
  });

  it("tags a few well-known champions", () => {
    expect(tags.Teemo).toEqual(["lore:yordle"]);
    expect(tags.Aatrox).toEqual(["lore:darkin"]);
    expect(tags.Kayn).toEqual(["lore:darkin"]);
    expect(tags.Blitzcrank).toEqual(["lore:golem"]);
    expect(tags.Xayah).toEqual(["lore:vastayan"]);
    expect(tags.Amumu).toEqual(["lore:yordle"]);
    expect(tags.Pyke).toEqual(["lore:undead"]);
    expect(tags.Janna).toEqual(["lore:spirit-god"]);
    expect(tags.Bard).toBeUndefined();
    expect(tags.Yorick).toBeUndefined();
  });
});

describe("lore categories", () => {
  it("has one lore-family category per tag", () => {
    expect(LORE_CATEGORIES.map((c) => c.id)).toEqual(LORE_TAGS.map((tag) => `lore:${tag}`));
    expect(LORE_CATEGORIES.every((c) => c.family === "lore")).toBe(true);
    expect(LORE_CATEGORIES[0]?.labelKey).toBe("category.lore.yordle");
  });
});
