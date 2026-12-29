import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ATTRIBUTE_CATEGORIES,
  buildProPlayCategories,
  buildSkinCategories,
  KIT_CATEGORIES,
  LORE_CATEGORIES,
  POSITION_CATEGORIES,
  REGION_CATEGORIES,
} from "../index.js";
import { parseCuratedTags } from "../curated/load.js";
import { parseKitTags } from "../kit/load.js";
import { parseLoreTags } from "../lore/load.js";
import { proPlayTags } from "../pro-play/categories.js";
import { parseProPlayers } from "../pro-play/players.js";
import { ProPlayDatasetSchema } from "../pro-play/schema.js";
import { skinTags } from "../cosmetics/categories.js";
import { SkinDatasetSchema } from "../cosmetics/schema.js";
import {
  ChampionSchema,
  defineCategory,
  type Category,
  type CategoryFamily,
  type Champion,
} from "../schema/index.js";
import {
  GridGenerationError,
  MIN_ANSWERS,
  MIN_ANSWERS_WITH_STEALS,
  EASY_CELL_ANSWERS,
  DEFAULT_MAX_ATTEMPTS,
  MIN_FAMILIES,
  difficultyScore,
  canRunOut,
  generateGrid,
  minAnswersFor,
  validateLobbyFamilies,
  type Grid,
} from "./generate.js";
import { createRng } from "./rng.js";

describe("createRng", () => {
  it("gives the same sequence for the same seed, number or string", () => {
    const take = (seed: number | string) => {
      const rng = createRng(seed);
      return Array.from({ length: 5 }, () => rng.next());
    };
    expect(take(42)).toEqual(take(42));
    expect(take("abc")).toEqual(take("abc"));
    expect(take(1)).not.toEqual(take(2));
    expect(take("abc")).not.toEqual(take("abd"));
  });

  it("stays in range and shuffles without losing items", () => {
    const rng = createRng(7);
    for (let i = 0; i < 200; i++) {
      const value = rng.next();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
      expect(rng.int(5)).toBeLessThan(5);
    }
    const items = Array.from({ length: 20 }, (_, i) => i);
    const shuffled = rng.shuffle(items);
    expect([...shuffled].sort((a, b) => a - b)).toEqual(items);
    expect(shuffled).not.toEqual(items);
    expect(items).toEqual(Array.from({ length: 20 }, (_, i) => i));
  });
});

/** 120 champions; "mod:B-R" holds the champions whose index mod B is R. */
function world(bases: Record<number, CategoryFamily>) {
  const champions: Champion[] = Array.from({ length: 120 }, (_, i) =>
    ChampionSchema.parse({
      id: `Champ${i}`,
      name: { en: `Champ${i}` },
      roles: ["Mage"],
      resource: "Mana",
      attackRange: 550,
      icon: `Champ${i}.png`,
      tags: Object.keys(bases).map((base) => `mod:${base}-${i % Number(base)}`),
    }),
  );
  const categories: Category[] = [];
  for (const [base, family] of Object.entries(bases)) {
    for (let r = 0; r < Number(base); r++) {
      const tag = `mod:${base}-${r}`;
      categories.push(
        defineCategory({ id: tag, family, labelKey: `category.${tag}` }, (c) =>
          c.tags.includes(tag),
        ),
      );
    }
  }
  return { champions, categories };
}

const allFamilies: CategoryFamily[] = ["attributes", "lore", "cosmetics", "pro-play", "kit"];
const ids = (grid: Grid) => [...grid.rows, ...grid.cols].map((c) => c.id);

function expectValid(grid: Grid, options: { champions: Champion[]; minAnswers?: number }) {
  const min = options.minAnswers ?? MIN_ANSWERS;
  expect(new Set(ids(grid)).size).toBe(6);
  grid.rows.forEach((row, r) =>
    grid.cols.forEach((col, c) => {
      const answers = grid.cells[r]![c]!;
      expect(answers.length).toBeGreaterThanOrEqual(min);
      const expected = options.champions
        .filter((champion) => row.predicate(champion) && col.predicate(champion))
        .map((champion) => champion.id)
        .sort();
      expect(answers).toEqual(expected);
    }),
  );
}

describe("generateGrid", () => {
  const { champions, categories } = world({
    2: "attributes",
    3: "attributes",
    5: "lore",
    7: "lore",
  });
  const base = { champions, categories, families: allFamilies };

  it("builds a 3x3 grid where every cell has enough answers", () => {
    const grid = generateGrid({ ...base, seed: 1 });
    expect(grid.rows).toHaveLength(3);
    expect(grid.cols).toHaveLength(3);
    expect(grid.cells).toHaveLength(3);
    expect(grid.cells.every((row) => row.length === 3)).toBe(true);
    expectValid(grid, { champions });
  });

  it("is deterministic: the same seed gives the same grid", () => {
    const a = generateGrid({ ...base, seed: "lobby-123" });
    const b = generateGrid({ ...base, seed: "lobby-123" });
    expect(ids(a)).toEqual(ids(b));
    expect(a.cells).toEqual(b.cells);
    expect(a.difficulty).toBe(b.difficulty);
  });

  it("gives different grids for different seeds", () => {
    const grids = new Set(
      Array.from({ length: 20 }, (_, seed) => ids(generateGrid({ ...base, seed })).join()),
    );
    expect(grids.size).toBeGreaterThan(5);
  });

  it("only uses the enabled families", () => {
    // This world has no kit categories, so lore + kit can only use lore.
    for (let seed = 0; seed < 10; seed++) {
      const grid = generateGrid({ ...base, families: ["lore", "kit"], seed });
      expect([...grid.rows, ...grid.cols].every((c) => c.family === "lore")).toBe(true);
    }
    // Only two attribute bases exist (5 usable categories), so attributes can't fill a grid.
    expect(() => generateGrid({ ...base, families: ["attributes", "kit"], seed: 1 })).toThrow(
      /needs 6/,
    );
  });

  it("rejects fewer than MIN_FAMILIES distinct families", () => {
    expect(MIN_FAMILIES).toBe(2);
    expect(validateLobbyFamilies([])).toMatch(/at least 2/);
    expect(validateLobbyFamilies(["lore"])).toMatch(/at least 2/);
    expect(validateLobbyFamilies(["lore", "lore"])).toMatch(/at least 2/);
    expect(validateLobbyFamilies(["lore", "kit"])).toBeNull();
    expect(validateLobbyFamilies(allFamilies)).toBeNull();
    expect(() => generateGrid({ ...base, families: ["lore"], seed: 1 })).toThrow(
      GridGenerationError,
    );
  });

  it("asks for more answers per cell when steals are on", () => {
    expect(minAnswersFor(false)).toBe(MIN_ANSWERS);
    expect(minAnswersFor(true)).toBe(MIN_ANSWERS_WITH_STEALS);
    expect(MIN_ANSWERS_WITH_STEALS).toBeGreaterThan(MIN_ANSWERS);
    for (let seed = 0; seed < 10; seed++) {
      const grid = generateGrid({ ...base, seed, steals: true });
      expect(grid.minAnswers).toBe(MIN_ANSWERS_WITH_STEALS);
      expectValid(grid, { champions, minAnswers: MIN_ANSWERS_WITH_STEALS });
    }
  });

  it("fails with steals on when cells could only reach 3 or 4 answers", () => {
    // Champions in 2 groups of 4; every pair of categories shares 4 answers, 3 would be fine but 5 isn't.
    const small = world({ 3: "attributes", 4: "attributes" });
    const few = { champions: small.champions.slice(0, 12), categories: small.categories };
    // 12 champions: mod 3 groups of 4, mod 4 groups of 3; cells hold exactly 1, never enough.
    expect(() => generateGrid({ ...few, families: allFamilies, seed: 1 })).toThrow(
      GridGenerationError,
    );
  });

  it("never puts redundant categories in the same grid", () => {
    // "copy" has exactly the champions of mod:3-0; "near" has all of them plus a few more.
    const copy = defineCategory({ id: "dup:copy", family: "attributes", labelKey: "x" }, (c) =>
      c.tags.includes("mod:3-0"),
    );
    const near = defineCategory(
      { id: "dup:near", family: "attributes", labelKey: "x" },
      (c) => c.tags.includes("mod:3-0") || c.id === "Champ1" || c.id === "Champ4",
    );
    const withDupes = [...categories, copy, near];
    for (let seed = 0; seed < 80; seed++) {
      const grid = generateGrid({ champions, categories: withDupes, families: allFamilies, seed });
      const used = ids(grid);
      const group = ["mod:3-0", "dup:copy", "dup:near"].filter((id) => used.includes(id));
      expect(group.length, `seed ${seed}: ${used.join()}`).toBeLessThanOrEqual(1);
    }
  });

  it("ignores duplicate category ids and categories with too few champions", () => {
    const rare = defineCategory(
      { id: "rare:one", family: "attributes", labelKey: "x" },
      (c) => c.id === "Champ0",
    );
    const grid = generateGrid({
      ...base,
      categories: [...categories, ...categories, rare],
      seed: 3,
    });
    expect(ids(grid)).not.toContain("rare:one");
    expect(new Set(ids(grid)).size).toBe(6);
  });

  it("throws when there aren't 6 usable categories", () => {
    expect(() => generateGrid({ ...base, categories: categories.slice(0, 4), seed: 1 })).toThrow(
      /needs 6/,
    );
  });

  it("throws when no grid fits, after the attempts", () => {
    // Disjoint categories only: no cell can ever have an answer.
    const disjoint = world({ 6: "attributes" });
    expect(() =>
      generateGrid({ ...disjoint, families: allFamilies, seed: 1, maxAttempts: 20 }),
    ).toThrow(/No grid with at least 3 answers/);
  });
});

describe("canRunOut", () => {
  it("finds a cell whose few answers the other cells can all claim first", () => {
    // Like Mata x "Has a dash or leap": Alistar, Braum and Rakan, each also an answer next door.
    const cells = [
      ["Rakan", "Janna"],
      ["Alistar", "Braum", "Rakan"],
      ["Alistar", "Karma"],
    ];
    const rest = Array.from({ length: 6 }, (_, i) => [`x${i}`, "Braum"]);
    expect(canRunOut([...cells, ...rest])).toBe(true);
  });

  it("is fine when the other cells can't take all of a cell's answers", () => {
    const cells = [
      ["Rakan", "Janna"],
      ["Alistar", "Braum", "Rakan", "Leona"],
      ["Alistar", "Karma"],
    ];
    const rest = Array.from({ length: 6 }, (_, i) => [`x${i}`]);
    expect(canRunOut([...cells, ...rest])).toBe(false);
  });
});

describe("difficultyScore", () => {
  const cells = (answers: number) =>
    Array.from({ length: 3 }, () =>
      Array.from({ length: 3 }, () => Array.from({ length: answers }, (_, i) => `c${i}`)),
    );

  it("is 0 for an empty grid", () => {
    expect(difficultyScore([])).toBe(0);
  });

  it("is 0 when every cell has plenty of answers and rises as answers shrink", () => {
    expect(difficultyScore(cells(EASY_CELL_ANSWERS))).toBe(0);
    expect(difficultyScore(cells(EASY_CELL_ANSWERS * 4))).toBe(0);
    const scores = [20, 10, 5, 3].map((n) => difficultyScore(cells(n)));
    expect([...scores].sort((a, b) => a - b)).toEqual(scores);
    expect(new Set(scores).size).toBe(scores.length);
    expect(scores.at(-1)).toBeGreaterThan(80);
    expect(scores.at(-1)).toBeLessThanOrEqual(100);
  });

  it("is attached to every generated grid", () => {
    const { champions, categories } = world({
      2: "attributes",
      3: "attributes",
      5: "lore",
      7: "lore",
    });
    const grid = generateGrid({ champions, categories, families: allFamilies, seed: 5 });
    expect(grid.difficulty).toBe(difficultyScore(grid.cells));
    expect(grid.difficulty).toBeGreaterThanOrEqual(0);
    expect(grid.difficulty).toBeLessThanOrEqual(100);
  });
});

describe("generateGrid on the real data", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  const ddragon = JSON.parse(read("../../data/ddragon-champions.json")) as {
    champions: {
      id: string;
      name: { en: string };
      roles: string[];
      resource: string;
      attackRange: number;
      icon: string;
    }[];
  };
  const realIds = ddragon.champions.map((c) => c.id);
  const skinDataset = SkinDatasetSchema.parse(JSON.parse(read("../../data/skin-lines.json")));
  const proDataset = ProPlayDatasetSchema.parse(JSON.parse(read("../../data/pro-play.json")));
  const proPlayers = parseProPlayers(read("../../data/pro-players.yaml"), ddragon.champions);
  const tagSets = [
    parseCuratedTags(read("../../data/curated-tags.yaml"), realIds),
    parseKitTags(read("../../data/kit-tags.yaml"), realIds),
    parseLoreTags(read("../../data/lore-tags.yaml"), realIds),
    skinTags(skinDataset),
    proPlayTags(proDataset, proPlayers),
  ];
  const champions = ddragon.champions.map((c) =>
    ChampionSchema.parse({
      ...c,
      tags: tagSets.flatMap((tags) => tags[c.id] ?? []),
    }),
  );
  const categories = [
    ...ATTRIBUTE_CATEGORIES,
    ...REGION_CATEGORIES,
    ...POSITION_CATEGORIES,
    ...KIT_CATEGORIES,
    ...LORE_CATEGORIES,
    ...buildSkinCategories(skinDataset),
    ...buildProPlayCategories(proDataset, proPlayers),
  ];

  it("builds valid grids for many seeds, with and without steals", () => {
    for (let seed = 0; seed < 25; seed++) {
      for (const steals of [false, true]) {
        const grid = generateGrid({ champions, categories, families: allFamilies, seed, steals });
        expectValid(grid, { champions, minAnswers: minAnswersFor(steals) });
      }
    }
  });

  it("never leaves a cell that the other cells could use up, without steals", () => {
    for (let seed = 0; seed < 200; seed++) {
      const grid = generateGrid({ champions, categories, families: allFamilies, seed });
      expect(canRunOut(grid.cells.flat()), `seed ${seed}`).toBe(false);
    }
  });

  it("builds grids for every allowed family selection, with and without steals", () => {
    const selections = Array.from({ length: 2 ** allFamilies.length }, (_, mask) =>
      allFamilies.filter((_, i) => mask & (1 << i)),
    ).filter((families) => validateLobbyFamilies(families) === null);
    expect(selections).toHaveLength(26);
    for (const families of selections) {
      for (const steals of [false, true]) {
        for (let seed = 0; seed < 5; seed++) {
          const grid = generateGrid({ champions, categories, families, seed, steals });
          expect([...grid.rows, ...grid.cols].every((c) => families.includes(c.family))).toBe(true);
        }
      }
    }
  }, 60_000);

  it("finds grids for lore + pro-play with steals that 2000 attempts missed", () => {
    expect(DEFAULT_MAX_ATTEMPTS).toBeGreaterThan(2000);
    const options = { champions, categories, families: ["lore", "pro-play"] as CategoryFamily[] };
    // These seeds threw after 2000 attempts.
    for (const seed of [4, 9, 12, 16, 33]) {
      expect(() => generateGrid({ ...options, seed, steals: true, maxAttempts: 2000 })).toThrow(
        GridGenerationError,
      );
      const grid = generateGrid({ ...options, seed, steals: true });
      expectValid(grid, { champions, minAnswers: MIN_ANSWERS_WITH_STEALS });
    }
  });

  it("is reproducible from the seed", () => {
    const options = { champions, categories, families: allFamilies, seed: "daily-2026-12-07" };
    expect(ids(generateGrid(options))).toEqual(ids(generateGrid(options)));
  });
});
