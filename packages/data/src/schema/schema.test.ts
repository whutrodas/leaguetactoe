import { describe, expect, it } from "vitest";
import {
  CategoryMetaSchema,
  ChampionListSchema,
  ChampionSchema,
  defineCategory,
  toCategoryMeta,
  DDRAGON_LOCALE,
  type Champion,
  type LocalizedName,
} from "./index.js";

const ahri = {
  id: "Ahri",
  name: { en: "Ahri", ko: "아리" },
  roles: ["Mage", "Assassin"],
  resource: "Mana",
  attackRange: 550,
  releaseYear: 2011,
  icon: "Ahri.png",
  tags: ["region:ionia"],
};

describe("ChampionSchema", () => {
  it("accepts a valid champion and defaults tags to []", () => {
    const parsed = ChampionSchema.parse({ ...ahri, tags: undefined });
    expect(parsed.tags).toEqual([]);
    expect(ChampionSchema.parse(ahri).name.ko).toBe("아리");
  });

  it("requires an English name", () => {
    expect(ChampionSchema.safeParse({ ...ahri, name: { ko: "아리" } }).success).toBe(false);
  });

  it("rejects unknown locales in names", () => {
    expect(ChampionSchema.safeParse({ ...ahri, name: { en: "Ahri", xx: "Ahri" } }).success).toBe(
      false,
    );
  });

  it("rejects an unknown role and an empty role list", () => {
    expect(ChampionSchema.safeParse({ ...ahri, roles: ["Wizard"] }).success).toBe(false);
    expect(ChampionSchema.safeParse({ ...ahri, roles: [] }).success).toBe(false);
  });

  it("names the unknown locale key in the error", () => {
    const result = ChampionSchema.safeParse({ ...ahri, name: { en: "Ahri", xx: "Ahri" } });
    expect(result.error?.issues[0]?.message).toContain("xx");
  });

  it("accepts nested namespaces in tags", () => {
    expect(ChampionSchema.safeParse({ ...ahri, tags: ["pro:player:faker"] }).success).toBe(true);
  });

  it("rejects malformed tags", () => {
    expect(ChampionSchema.safeParse({ ...ahri, tags: ["Ionia"] }).success).toBe(false);
  });

  it("rejects an impossible release year", () => {
    expect(ChampionSchema.safeParse({ ...ahri, releaseYear: 1999 }).success).toBe(false);
  });
});

describe("ChampionListSchema", () => {
  it("points the duplicate-id issue at the second champion", () => {
    const result = ChampionListSchema.safeParse([ahri, { ...ahri, id: "Lux" }, ahri]);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual([2, "id"]);
  });

  it("rejects duplicate ids", () => {
    const result = ChampionListSchema.safeParse([ahri, ahri]);
    expect(result.success).toBe(false);
  });

  it("accepts distinct champions", () => {
    expect(ChampionListSchema.safeParse([ahri, { ...ahri, id: "Lux" }]).success).toBe(true);
  });
});

describe("CategoryMetaSchema", () => {
  it.each(["Mage", "region:", "Region:x", "region x", ":x"])("rejects the id %j", (id) => {
    expect(CategoryMetaSchema.safeParse({ id, family: "attributes", labelKey: "k" }).success).toBe(
      false,
    );
  });

  it("accepts a nested namespace id", () => {
    expect(
      CategoryMetaSchema.safeParse({ id: "pro:player:faker", family: "pro-play", labelKey: "k" })
        .success,
    ).toBe(true);
  });
});

describe("LocalizedName type", () => {
  it("only allows supported locale keys", () => {
    const name: LocalizedName = { en: "Ahri" };
    // @ts-expect-error unknown locale keys must not type-check
    name.xx = "Ahri";
    expect(DDRAGON_LOCALE.zh).toBe("zh_CN");
  });
});

describe("Category", () => {
  const mage = defineCategory(
    { id: "class:mage", family: "attributes", labelKey: "category.class.mage" },
    (champion: Champion) => champion.roles.includes("Mage"),
  );

  it("evaluates its predicate against a champion", () => {
    const champion = ChampionSchema.parse(ahri);
    expect(mage.predicate(champion)).toBe(true);
    expect(mage.predicate({ ...champion, roles: ["Tank"] })).toBe(false);
  });

  it("validates metadata when defined", () => {
    expect(() =>
      defineCategory({ id: "Mage", family: "attributes", labelKey: "x" }, () => true),
    ).toThrow();
    expect(() =>
      defineCategory({ id: "class:mage", family: "unknown" as never, labelKey: "x" }, () => true),
    ).toThrow();
  });

  it("strips the predicate for clients", () => {
    const meta = toCategoryMeta(mage);
    expect(meta).toEqual({
      id: "class:mage",
      family: "attributes",
      labelKey: "category.class.mage",
    });
    expect(CategoryMetaSchema.safeParse(meta).success).toBe(true);
    expect("predicate" in meta).toBe(false);
  });
});
