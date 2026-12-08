import { describe, expect, it } from "vitest";
import { ChampionSchema, NAMESPACED_ID, type Champion } from "../schema/index.js";
import { ATTRIBUTE_CATEGORIES, MELEE_MAX_RANGE } from "./attributes.js";

const champion = (id: string, roles: string[], resource: string, attackRange: number): Champion =>
  ChampionSchema.parse({
    id,
    name: { en: id },
    roles,
    resource,
    attackRange,
    icon: `${id}.png`,
  });

const annie = champion("Annie", ["Mage"], "Mana", 625);
const garen = champion("Garen", ["Fighter", "Tank"], "Manaless", 175);
const lux = champion("Lux", ["Mage", "Support"], "Mana", 550);
const ahri = champion("Ahri", ["Mage", "Assassin"], "Mana", 550);
const renekton = champion("Renekton", ["Fighter", "Tank"], "Fury", 125);
const zed = champion("Zed", ["Assassin"], "Energy", 125);
const jinx = champion("Jinx", ["Marksman"], "Mana", 525);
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

  it("has 8 categories: 6 class and 2 range", () => {
    const count = (prefix: string) =>
      ATTRIBUTE_CATEGORIES.filter((c) => c.id.startsWith(prefix)).length;
    expect([count("class:"), count("range:")]).toEqual([6, 2]);
    expect(ATTRIBUTE_CATEGORIES).toHaveLength(8);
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
});
