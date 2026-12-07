import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { ChampionSchema, NAMESPACED_ID, type Champion } from "../schema/index.js";
import {
  MAX_SKIN_LINE_CATEGORIES,
  PRESTIGE_TAG,
  WORLDS_WINNER_TAG,
  buildSkinCategories,
  usableSkinLines,
  skinTags,
} from "./categories.js";
import { fetchSkinDataset, slugify } from "./fetch.js";
import { SkinDatasetSchema, type SkinDataset } from "./schema.js";

const champions = [
  { id: "Ahri", key: "103" },
  { id: "Akali", key: "84" },
  { id: "Lux", key: "99" },
];

const skin = (id: number, name: string, lines: number[] | null = []) => ({
  id,
  name,
  skinLines: lines === null ? null : lines.map((line) => ({ id: line })),
  extra: "ignored",
});

const skins = {
  "103000": skin(103000, "Ahri"),
  "103028": skin(103028, "K/DA ALL OUT Ahri", [91]),
  "103070": skin(103070, "Prestige K/DA Ahri", [91]),
  "84001": skin(84001, "Stinger Akali", null),
  "84013": skin(84013, "K/DA Akali", [91, 7]),
  "99001": skin(99001, "Sorceress Lux", [7]),
  "77001": skin(77001, "Skin of a champion we don't track", [91]),
  "5001": skin(5001, "Unknown key", [91]),
};
const skinLines = [
  { id: 0, name: "" },
  { id: 7, name: "Pool Party" },
  { id: 91, name: "K/DA" },
  { id: 500, name: "No Skins Yet" },
  { id: 501, name: "???" },
];

function fakeFetch() {
  const urls: string[] = [];
  const impl = vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    urls.push(url);
    if (url.endsWith("/v1/skins.json")) return Response.json(skins);
    if (url.endsWith("/v1/skinlines.json")) return Response.json(skinLines);
    if (url.endsWith("/content-metadata.json")) {
      return Response.json({ version: "16.24.8500000+branch.releases-16-24.content.release" });
    }
    return new Response("nope", { status: 404, statusText: "Not Found" });
  });
  return { fetch: impl as unknown as typeof fetch, urls };
}

describe("slugify", () => {
  it.each([
    ["K/DA", "k-da"],
    ["Pool Party", "pool-party"],
    ["PROJECT", "project"],
    ["La Ilusión", "la-ilusion"],
    ["  Dragon World! ", "dragon-world"],
    ["???", ""],
  ])("%j -> %j", (name, slug) => {
    expect(slugify(name)).toBe(slug);
  });
});

describe("fetchSkinDataset", () => {
  it("groups champions by skin line and finds prestige skins", async () => {
    const { fetch } = fakeFetch();
    const dataset = await fetchSkinDataset({ champions, patch: "16.23", fetch });
    expect(dataset).toEqual({
      patch: "16.23",
      skinLines: [
        { id: 91, name: "K/DA", slug: "k-da", championIds: ["Ahri", "Akali"] },
        { id: 7, name: "Pool Party", slug: "pool-party", championIds: ["Akali", "Lux"] },
      ],
      prestigeChampionIds: ["Ahri"],
    });
  });

  it("records the real patch of the latest snapshot when none is given", async () => {
    const { fetch, urls } = fakeFetch();
    const dataset = await fetchSkinDataset({ champions, fetch });
    expect(dataset.patch).toBe("16.24");
    expect(
      urls.filter((url) => url.includes("/v1/")).every((url) => url.includes("/latest/")),
    ).toBe(true);
  });

  it("fails on an unreadable CommunityDragon version", async () => {
    const odd = vi.fn(async (input: string | URL | Request) =>
      String(input).endsWith("/content-metadata.json")
        ? Response.json({ version: "weird" })
        : Response.json({}),
    );
    await expect(
      fetchSkinDataset({ champions, fetch: odd as unknown as typeof fetch }),
    ).rejects.toThrow(/Unexpected CommunityDragon version/);
  });

  it("requests the given patch, or latest by default", async () => {
    const a = fakeFetch();
    await fetchSkinDataset({ champions, patch: "16.23", fetch: a.fetch });
    expect(a.urls.every((url) => url.includes("raw.communitydragon.org/16.23/"))).toBe(true);
    expect(a.urls.some((url) => url.includes("content-metadata"))).toBe(false);
  });

  it("fails clearly on an HTTP error", async () => {
    const failing = vi.fn(async () => new Response("", { status: 503, statusText: "Unavailable" }));
    await expect(
      fetchSkinDataset({ champions, fetch: failing as unknown as typeof fetch }),
    ).rejects.toThrow(/503/);
  });

  it("rejects two skin lines with the same slug", () => {
    const line = (id: number) => ({ id, name: "Same", slug: "same", championIds: ["Ahri"] });
    expect(
      SkinDatasetSchema.safeParse({
        patch: "x",
        skinLines: [line(1), line(2)],
        prestigeChampionIds: [],
      }).success,
    ).toBe(false);
  });

  it("reserves the slug 'prestige'", () => {
    const result = SkinDatasetSchema.safeParse({
      patch: "x",
      skinLines: [{ id: 1, name: "Prestige", slug: "prestige", championIds: ["Ahri"] }],
      prestigeChampionIds: [],
    });
    expect(result.success).toBe(false);
  });
});

describe("skin tags and categories", () => {
  const line = (slug: string, count: number) => ({
    id: count,
    name: slug,
    slug,
    championIds: Array.from({ length: count }, (_, i) => `Champ${i}`),
  });
  const dataset: SkinDataset = {
    patch: "16.23",
    skinLines: [line("big", 4), line("small", 2)],
    prestigeChampionIds: ["Champ0", "Other"],
  };

  it("tags skin lines and prestige", () => {
    const tags = skinTags(dataset);
    expect(tags.Champ0).toEqual(["skin:big", "skin:small", PRESTIGE_TAG]);
    expect(tags.Champ3).toEqual(["skin:big"]);
    expect(tags.Other).toEqual([PRESTIGE_TAG]);
  });

  it("only makes categories for the most populated skin lines, ties go to the older line", () => {
    // 12 lines with 3..14 champions, plus one that ties with the 10th.
    const lines = [
      ...Array.from({ length: 12 }, (_, i) => line(`line-${String(i).padStart(2, "0")}`, i + 3)),
      { ...line("a-tied", 5), id: 1 },
    ];
    const big: SkinDataset = { patch: "16.23", skinLines: lines, prestigeChampionIds: [] };
    const slugs = buildSkinCategories(big)
      .map((c) => c.id)
      .filter((id) => id !== "skin:prestige" && id !== "skin:worlds-winner");
    expect(slugs).toHaveLength(MAX_SKIN_LINE_CATEGORIES);
    // 14 champions down to 6 (line-11 to line-03), then "a-tied" (older, id 1) wins the 5-champion tie against line-02 (id 5).
    expect(slugs[0]).toBe("skin:line-11");
    expect(slugs).toContain("skin:a-tied");
    expect(slugs).not.toContain("skin:line-02");
    expect(slugs).not.toContain("skin:line-02");
    expect(slugs).not.toContain("skin:line-01");
    const tags = skinTags(big);
    expect(Object.values(tags).flat()).not.toContain("skin:line-00");
  });

  it("never makes a category for an excluded line, however big", () => {
    const withLegacy: SkinDataset = {
      patch: "16.23",
      skinLines: [line("legacy", 50), line("big", 4)],
      prestigeChampionIds: [],
    };
    const ids = buildSkinCategories(withLegacy).map((c) => c.id);
    expect(ids).toContain("skin:big");
    expect(ids).not.toContain("skin:legacy");
    expect(Object.values(skinTags(withLegacy)).flat()).not.toContain("skin:legacy");
  });

  it("follows the data: a line that grows past the 10th takes its place", () => {
    const lines = Array.from({ length: 10 }, (_, i) => line(`old-${i}`, 20 + i));
    const rising = line("rising", 15);
    const before: SkinDataset = {
      patch: "a",
      skinLines: [...lines, rising],
      prestigeChampionIds: [],
    };
    const after: SkinDataset = {
      patch: "b",
      skinLines: [
        ...lines,
        { ...rising, championIds: Array.from({ length: 21 }, (_, i) => `C${i}`) },
      ],
      prestigeChampionIds: [],
    };
    const slugs = (dataset: SkinDataset) => usableSkinLines(dataset).map((l) => l.slug);
    expect(slugs(before)).not.toContain("rising");
    expect(slugs(after)).toContain("rising");
    expect(slugs(after)).not.toContain("old-0");
    expect(slugs(after)).toHaveLength(MAX_SKIN_LINE_CATEGORIES);
  });

  it("tags champions with a skin from any World Champions line as worlds-winner", () => {
    const worlds = (year: number, ids: string[]) => ({
      id: year,
      name: `World Champions: ${year}`,
      slug: `world-champions-${year}`,
      championIds: ids,
    });
    const withWorlds: SkinDataset = {
      patch: "16.23",
      skinLines: [
        worlds(2011, ["Janna", "Corki"]),
        worlds(2012, ["Janna", "Orianna"]),
        { id: 9, name: "World Championship", slug: "world-championship", championIds: ["Riven"] },
      ],
      prestigeChampionIds: [],
    };
    const tags = skinTags(withWorlds);
    for (const id of ["Janna", "Corki", "Orianna"]) {
      expect(tags[id]?.filter((tag) => tag === WORLDS_WINNER_TAG)).toHaveLength(1);
    }
    expect(tags.Riven ?? []).not.toContain(WORLDS_WINNER_TAG);
  });

  it("builds a cosmetics category for prestige, worlds winners and each usable line", () => {
    const categories = buildSkinCategories(dataset);
    expect(categories.map((c) => c.id)).toEqual([
      "skin:prestige",
      "skin:worlds-winner",
      "skin:big",
      "skin:small",
    ]);
    expect(categories.every((c) => c.family === "cosmetics")).toBe(true);
    expect(categories[2]?.labelKey).toBe("category.skin.big");
    expect(categories[1]?.labelKey).toBe("category.skin.worlds-winner");
    const champion = ChampionSchema.parse({
      id: "Ahri",
      name: { en: "Ahri" },
      roles: ["Mage"],
      resource: "Mana",
      attackRange: 550,
      releaseYear: 2011,
      icon: "Ahri.png",
      tags: ["skin:big"],
    });
    expect(categories[2]?.predicate(champion)).toBe(true);
    expect(categories[0]?.predicate(champion)).toBe(false);
  });
});

describe("skin-lines.json", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  const dataset = SkinDatasetSchema.parse(JSON.parse(read("../../data/skin-lines.json")));
  const realIds = new Set(
    (
      JSON.parse(read("../../data/ddragon-champions.json")) as { champions: { id: string }[] }
    ).champions.map((c) => c.id),
  );

  it("only names real champions", () => {
    for (const line of dataset.skinLines) {
      for (const id of line.championIds) expect(realIds.has(id), `${line.slug}: ${id}`).toBe(true);
    }
    for (const id of dataset.prestigeChampionIds) expect(realIds.has(id)).toBe(true);
  });

  it("has K/DA with its known champions and a prestige list", () => {
    const kda = dataset.skinLines.find((l) => l.slug === "k-da");
    expect(kda?.championIds).toEqual(expect.arrayContaining(["Ahri", "Akali", "Evelynn", "Kaisa"]));
    expect(dataset.prestigeChampionIds.length).toBeGreaterThan(10);
  });

  it("tags Worlds-winning skin owners", () => {
    const tags = skinTags(dataset);
    expect(tags.Janna).toContain(WORLDS_WINNER_TAG);
    expect(tags.LeeSin).toContain(WORLDS_WINNER_TAG);
    expect(tags.Ahri ?? []).not.toContain(WORLDS_WINNER_TAG);
  });

  it("makes categories for the 10 most populated lines", () => {
    const slugs = buildSkinCategories(dataset)
      .map((c) => c.id)
      .filter((id) => id !== "skin:prestige" && id !== "skin:worlds-winner");
    expect(slugs).toHaveLength(MAX_SKIN_LINE_CATEGORIES);
    expect(slugs.slice(0, 3)).toEqual(["skin:high-noon", "skin:spirit-blossom", "skin:day-job"]);
    expect(slugs).not.toContain("skin:legacy");
  });

  it("produces valid tags and categories with at least one champion each", () => {
    const tags = skinTags(dataset);
    const all = [...realIds].map((id): Champion =>
      ChampionSchema.parse({
        id,
        name: { en: id },
        roles: ["Mage"],
        resource: "Mana",
        attackRange: 550,
        releaseYear: 2011,
        icon: `${id}.png`,
        tags: tags[id] ?? [],
      }),
    );
    for (const list of Object.values(tags)) {
      expect(list.every((tag) => NAMESPACED_ID.test(tag))).toBe(true);
    }
    for (const category of buildSkinCategories(dataset)) {
      expect(all.some(category.predicate), category.id).toBe(true);
    }
  });
});
