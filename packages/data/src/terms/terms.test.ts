import { describe, expect, it } from "vitest";
import { applyLabels, parseTerms, termLabels } from "./terms.js";

const language = (overrides: Record<string, string> = {}) => ({
  data: {
    Assassin: "Assassin",
    Fighter: "Combattant",
    Mage: "Mage",
    Marksman: "Tireur",
    Support: "Soutien",
    Tank: "Tank",
    ...overrides,
  },
});
const lines = (names: Record<number, string>) =>
  Object.entries(names).map(([id, name]) => ({ id: Number(id), name }));

const english = parseTerms(language(), lines({ 39: "High Noon", 12: "Blood Moon" }));
const french = parseTerms(language(), lines({ 39: "Midi", 12: "Lune de sang" }));
const refs = [
  { slug: "high-noon", id: 39, name: "High Noon" },
  { slug: "blood-moon", id: 12, name: "Blood Moon" },
];

describe("parseTerms", () => {
  it("reads the six classes and the skin lines", () => {
    expect(french.classes.marksman).toBe("Tireur");
    expect(french.skinLines.get(39)).toBe("Midi");
  });

  it("refuses a language file without a class", () => {
    const broken = { data: { Mage: "Mage" } };
    expect(() => parseTerms(broken, [])).toThrow(/no "Assassin"/);
  });
});

describe("termLabels", () => {
  it("builds class and skin line labels from Riot's words", () => {
    const { labels, missing, renamed } = termLabels("fr", french, english, refs);
    expect(labels["category.class.fighter"]).toBe("Combattant");
    expect(labels["category.skin.high-noon"]).toBe("Skin Midi");
    expect(labels["category.skin.blood-moon"]).toBe("Skin Lune de sang");
    expect(missing).toEqual([]);
    expect(renamed).toEqual([]);
  });

  it("lists a line Riot has no name for instead of guessing", () => {
    const partial = parseTerms(language(), lines({ 39: "Midi" }));
    const { labels, missing } = termLabels("fr", partial, english, refs);
    expect(missing).toEqual(["blood-moon"]);
    expect(labels["category.skin.blood-moon"]).toBeUndefined();
  });

  it("flags a line id that now means something else and leaves its label alone", () => {
    const moved = parseTerms(language(), lines({ 39: "High Noon Gothic", 12: "Blood Moon" }));
    const { labels, renamed } = termLabels("fr", french, moved, refs);
    expect(renamed).toEqual(["high-noon (39)"]);
    expect(labels["category.skin.high-noon"]).toBeUndefined();
    expect(labels["category.skin.blood-moon"]).toBe("Skin Lune de sang");
  });

  it("doesn't fill skin lines for a language without a template", () => {
    const { labels, missing } = termLabels("de", french, english, refs);
    expect(missing).toEqual(["high-noon", "blood-moon"]);
    expect(labels["category.class.tank"]).toBe("Tank");
  });
});

describe("applyLabels", () => {
  const file = { category: { class: { tank: "x" }, skin: { "high-noon": "y" } }, other: "keep" };

  it("replaces existing labels and leaves the rest alone", () => {
    const next = applyLabels(file, {
      "category.class.tank": "Tank",
      "category.skin.high-noon": "Z",
    });
    expect(next).toEqual({
      category: { class: { tank: "Tank" }, skin: { "high-noon": "Z" } },
      other: "keep",
    });
    expect(file.category.class.tank).toBe("x");
  });

  it("adds a label the file doesn't have yet, such as a new skin line", () => {
    const next = applyLabels(file, { "category.skin.blood-moon": "Skin Lune de sang" });
    expect(next).toMatchObject({ category: { skin: { "blood-moon": "Skin Lune de sang" } } });
  });

  it("refuses a key outside the file's groups", () => {
    expect(() => applyLabels(file, { "category.lane.top": "Haut" })).toThrow(/no group/);
    expect(() => applyLabels(file, { "category.class": "x" })).toThrow(/a group, not a text/);
  });
});
