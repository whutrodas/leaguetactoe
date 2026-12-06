import { describe, expect, it } from "vitest";
import { ChampionSchema, NAMESPACED_ID, type Champion } from "../schema/index.js";
import {
  ATTRIBUTE_CATEGORIES,
  MELEE_MAX_RANGE,
  RELEASE_YEAR_BUCKETS,
  releaseYearBucketKey,
} from "./attributes.js";

const champion = (
  id: string,
  roles: string[],
  resource: string,
  attackRange: number,
  releaseYear: number,
): Champion =>
  ChampionSchema.parse({
    id,
    name: { en: id },
    roles,
    resource,
    attackRange,
    releaseYear,
    icon: `${id}.png`,
  });

const annie = champion("Annie", ["Mage"], "Mana", 625, 2009);
const garen = champion("Garen", ["Fighter", "Tank"], "Manaless", 175, 2010);
const lux = champion("Lux", ["Mage", "Support"], "Mana", 550, 2010);
const ahri = champion("Ahri", ["Mage", "Assassin"], "Mana", 550, 2011);
const renekton = champion("Renekton", ["Fighter", "Tank"], "Fury", 125, 2011);
const zed = champion("Zed", ["Assassin"], "Energy", 125, 2012);
const jinx = champion("Jinx", ["Marksman"], "Mana", 525, 2013);
const all = [annie, garen, lux, ahri, renekton, zed, jinx];

/** Ids of the champions a category accepts, among the known ones above. */
function members(id: string): string[] {
  const category = ATTRIBUTE_CATEGORIES.find((c) => c.id === id);
  if (!category) throw new Error(`No category ${id}`);
  return all.filter(category.predicate).map((c) => c.id);
}

describe("attribute categories", () => {
  it("all belong to the attributes family and have unique ids", () => {
    const ids = ATTRIBUTE_CATEGORIES.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ATTRIBUTE_CATEGORIES.every((c) => c.family === "attributes")).toBe(true);
    expect(ids.every((id) => NAMESPACED_ID.test(id))).toBe(true);
  });

  it("has 15 categories: 6 class, 2 range and 7 release year", () => {
    const count = (prefix: string) =>
      ATTRIBUTE_CATEGORIES.filter((c) => c.id.startsWith(prefix)).length;
    expect([count("class:"), count("range:"), count("year:")]).toEqual([6, 2, 7]);
    expect(ATTRIBUTE_CATEGORIES).toHaveLength(15);
  });

  it("has no resource categories (Mana covers most of the roster)", () => {
    expect(ATTRIBUTE_CATEGORIES.some((c) => c.id.startsWith("resource:"))).toBe(false);
  });

  it.each([
    ["class:mage", ["Annie", "Lux", "Ahri"]],
    ["class:assassin", ["Ahri", "Zed"]],
    ["class:fighter", ["Garen", "Renekton"]],
    ["class:tank", ["Garen", "Renekton"]],
    ["class:marksman", ["Jinx"]],
    ["class:support", ["Lux"]],
  ])("%s matches by role", (id, expected) => {
    expect(members(id)).toEqual(expected);
  });

  it("splits melee from ranged at the melee range limit", () => {
    expect(members("range:melee")).toEqual(["Garen", "Renekton", "Zed"]);
    expect(members("range:ranged")).toEqual(["Annie", "Lux", "Ahri", "Jinx"]);
    const edge = { ...garen, attackRange: MELEE_MAX_RANGE };
    const melee = ATTRIBUTE_CATEGORIES.find((c) => c.id === "range:melee")!;
    const ranged = ATTRIBUTE_CATEGORIES.find((c) => c.id === "range:ranged")!;
    expect(melee.predicate(edge)).toBe(true);
    expect(ranged.predicate(edge)).toBe(false);
  });

  it.each([
    ["year:2009", ["Annie"]],
    ["year:2010", ["Garen", "Lux"]],
    ["year:2011", ["Ahri", "Renekton"]],
    ["year:2012-2013", ["Zed", "Jinx"]],
    ["year:2014-2016", []],
    ["year:2017-2019", []],
    ["year:2020-plus", []],
  ])("%s matches by release year", (id, expected) => {
    expect(members(id)).toEqual(expected);
  });

  describe("release-year buckets", () => {
    const buckets = RELEASE_YEAR_BUCKETS;
    const inBucket = (bucket: (typeof buckets)[number], year: number) =>
      ATTRIBUTE_CATEGORIES.find((c) => c.id === `year:${releaseYearBucketKey(bucket)}`)!.predicate({
        ...annie,
        releaseYear: year,
      });

    it("start at 2009, are sorted, have no gaps or overlaps, and only the last is open", () => {
      expect(buckets[0]?.from).toBe(2009);
      buckets.forEach((bucket, i) => {
        const next = buckets[i + 1];
        if (next) {
          expect(bucket.to).toBeDefined();
          expect(bucket.to!).toBeGreaterThanOrEqual(bucket.from);
          expect(next.from).toBe(bucket.to! + 1);
        } else {
          expect(bucket.to).toBeUndefined();
        }
      });
    });

    it("name ids as a year, a range or '-plus'", () => {
      expect(buckets.map(releaseYearBucketKey)).toEqual([
        "2009",
        "2010",
        "2011",
        "2012-2013",
        "2014-2016",
        "2017-2019",
        "2020-plus",
      ]);
    });

    it("accept the first and last year and reject the years just outside", () => {
      for (const bucket of buckets) {
        expect(inBucket(bucket, bucket.from)).toBe(true);
        expect(inBucket(bucket, bucket.from - 1)).toBe(false);
        if (bucket.to !== undefined) {
          expect(inBucket(bucket, bucket.to)).toBe(true);
          expect(inBucket(bucket, bucket.to + 1)).toBe(false);
        }
      }
    });

    it("lets the open bucket accept a far-future year", () => {
      expect(inBucket(buckets.at(-1)!, 2031)).toBe(true);
    });

    it("put every year from 2009 to 2040 in exactly one bucket", () => {
      for (let year = 2009; year <= 2040; year++) {
        expect(buckets.filter((bucket) => inBucket(bucket, year))).toHaveLength(1);
      }
    });
  });
});
