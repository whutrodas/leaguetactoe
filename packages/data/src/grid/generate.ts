import { MIN_CATEGORY_FAMILIES } from "@leaguetactoe/shared";
import type { Category, CategoryFamily, Champion } from "../schema/index.js";
import { createRng } from "./rng.js";

/** Fewest valid champions a cell must have. */
export const MIN_ANSWERS = 3;
/** With steals on, answers get used up and taken over, so cells need more. */
export const MIN_ANSWERS_WITH_STEALS = 5;

/**
 * Two categories are redundant when this share of the smaller one is also in the
 * other (Mage x Mage, or a category that almost implies the other): the cell
 * would be trivial and the pair adds nothing to the grid.
 */
export const REDUNDANCY_THRESHOLD = 0.9;

/** A cell with this many answers or more counts as fully easy in the difficulty score. */
export const EASY_CELL_ANSWERS = 25;

/**
 * Rows are picked before columns, so many attempts find no columns that fit.
 * 2000 missed valid grids for some seeds (lore + pro-play with steals); a
 * search that finds nothing at 20000 still ends in about 100 ms.
 */
export const DEFAULT_MAX_ATTEMPTS = 20000;

/**
 * Attempts spent looking for a grid where no cell can run out of answers, once a grid with such a
 * cell has been found. Normal family choices find a safe grid within a few dozen attempts.
 */
export const SAFE_GRID_ATTEMPTS = 2000;

/** Fewest category families a lobby can enable. See `MIN_CATEGORY_FAMILIES` in shared. */
export const MIN_FAMILIES = MIN_CATEGORY_FAMILIES;

export function minAnswersFor(steals: boolean): number {
  return steals ? MIN_ANSWERS_WITH_STEALS : MIN_ANSWERS;
}

/**
 * Checks a lobby's enabled families before a grid is generated, for the server
 * and the settings form alike. Returns why the selection is not allowed, or
 * null when it is.
 */
export function validateLobbyFamilies(families: readonly CategoryFamily[]): string | null {
  const distinct = new Set(families).size;
  if (distinct < MIN_FAMILIES) {
    return `Enable at least ${MIN_FAMILIES} category families (${distinct} enabled)`;
  }
  return null;
}

export type Triple<T> = readonly [T, T, T];

export interface GridOptions {
  /** Every champion in the game, with their tags. */
  champions: readonly Champion[];
  /** All categories that exist. Only those in `families` are used. */
  categories: readonly Category[];
  /** The category families the lobby has enabled. */
  families: readonly CategoryFamily[];
  /** The same seed and inputs always give the same grid. */
  seed: number | string;
  /** Raises the minimum number of answers per cell. Default false. */
  steals?: boolean;
  /** Overrides the minimum number of answers per cell. */
  minAnswers?: number;
  maxAttempts?: number;
}

export interface Grid {
  rows: Triple<Category>;
  cols: Triple<Category>;
  /** `cells[row][column]` is the sorted champion ids that fit both categories. */
  cells: string[][][];
  /** 0 (every cell has plenty of answers) to 100 (every cell has very few). */
  difficulty: number;
  minAnswers: number;
  seed: number | string;
}

export class GridGenerationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GridGenerationError";
  }
}

/** 0 to 100: the average, over the 9 cells, of how far each is from having plenty of answers. */
export function difficultyScore(cells: readonly (readonly (readonly string[])[])[]): number {
  const all = cells.flat();
  if (all.length === 0) return 0;
  const total = all.reduce(
    (sum, answers) => sum + (1 - Math.min(answers.length, EASY_CELL_ANSWERS) / EASY_CELL_ANSWERS),
    0,
  );
  return Math.round((total / all.length) * 100);
}

/**
 * Whether some cell could be left with no champion to claim it. Each other cell claims one
 * champion, and the worst case is that they all take ones this cell needs: the most of this
 * cell's answers they can use up is a maximum matching between the other cells and those answers.
 * A cell is safe when that is still fewer than its answers, whatever order the cells are claimed
 * in. Wrong guesses use nothing up, so they don't count. Steals can use up more, which this doesn't
 * cover: guaranteeing that too would drop most pro players' categories (see the PR notes).
 */
export function canRunOut(cells: readonly (readonly string[])[]): boolean {
  return cells.some((answers, cell) => mostUsedByOthers(cells, cell) >= answers.length);
}

function mostUsedByOthers(cells: readonly (readonly string[])[], cell: number): number {
  const needed = new Set(cells[cell]);
  const options = cells.map((answers, other) =>
    other === cell ? [] : answers.filter((id) => needed.has(id)),
  );
  const takenBy = new Map<string, number>();
  // Kuhn's augmenting paths: 9 cells, so this stays tiny.
  const assign = (other: number, seen: Set<string>): boolean => {
    for (const id of options[other] ?? []) {
      if (seen.has(id)) continue;
      seen.add(id);
      const holder = takenBy.get(id);
      if (holder === undefined || assign(holder, seen)) {
        takenBy.set(id, other);
        return true;
      }
    }
    return false;
  };
  let used = 0;
  for (let other = 0; other < cells.length; other++) {
    if (other !== cell && assign(other, new Set())) used++;
  }
  return used;
}

interface Candidate {
  category: Category;
  members: ReadonlySet<string>;
}

/**
 * Picks 3 row and 3 column categories from the enabled families so that every
 * cell has at least the minimum number of valid champions, and no two of the
 * six categories are redundant. Random, but seedable: the same seed and inputs
 * give the same grid. Throws GridGenerationError if fewer than MIN_FAMILIES
 * families are enabled or no grid is found.
 */
export function generateGrid(options: GridOptions): Grid {
  const familyProblem = validateLobbyFamilies(options.families);
  if (familyProblem) throw new GridGenerationError(familyProblem);
  const minAnswers = options.minAnswers ?? minAnswersFor(options.steals ?? false);
  const maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  const enabled = new Set(options.families);
  const rng = createRng(options.seed);

  const pool: Candidate[] = [];
  const seen = new Set<string>();
  for (const category of options.categories) {
    if (!enabled.has(category.family) || seen.has(category.id)) continue;
    seen.add(category.id);
    const members = new Set(options.champions.filter(category.predicate).map((c) => c.id));
    if (members.size >= minAnswers) pool.push({ category, members });
  }
  if (pool.length < 6) {
    throw new GridGenerationError(
      `Only ${pool.length} usable categories in the families [${options.families.join(", ")}]; a grid needs 6`,
    );
  }

  const overlapCache = new Map<string, number>();
  const overlap = (a: Candidate, b: Candidate): number => {
    const key =
      a.category.id < b.category.id
        ? `${a.category.id}|${b.category.id}`
        : `${b.category.id}|${a.category.id}`;
    let count = overlapCache.get(key);
    if (count === undefined) {
      const [small, large] = a.members.size <= b.members.size ? [a, b] : [b, a];
      count = 0;
      for (const id of small.members) if (large.members.has(id)) count++;
      overlapCache.set(key, count);
    }
    return count;
  };
  const redundant = (a: Candidate, b: Candidate) =>
    overlap(a, b) / Math.min(a.members.size, b.members.size) >= REDUNDANCY_THRESHOLD;

  /** Picks up to `count` candidates from `from` (in order) that are pairwise not redundant. */
  const takeDistinct = (from: readonly Candidate[], count: number, avoid: readonly Candidate[]) => {
    const chosen: Candidate[] = [];
    for (const candidate of from) {
      if (avoid.some((other) => redundant(candidate, other))) continue;
      if (chosen.some((other) => redundant(candidate, other))) continue;
      chosen.push(candidate);
      if (chosen.length === count) break;
    }
    return chosen;
  };

  let fallback: Grid | undefined;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const order = rng.shuffle(pool);
    const rows = takeDistinct(order, 3, []);
    if (rows.length < 3) continue;

    // Columns must be non-redundant with the rows and share enough champions with each of them.
    const fits = order.filter(
      (candidate) =>
        !rows.includes(candidate) && rows.every((row) => overlap(row, candidate) >= minAnswers),
    );
    const cols = takeDistinct(fits, 3, rows);
    if (cols.length < 3) continue;

    const cells = rows.map((row) =>
      cols.map((col) => [...row.members].filter((id) => col.members.has(id)).sort()),
    );
    const grid: Grid = {
      rows: rows.map((r) => r.category) as unknown as Triple<Category>,
      cols: cols.map((c) => c.category) as unknown as Triple<Category>,
      cells,
      difficulty: difficultyScore(cells),
      minAnswers,
      seed: options.seed,
    };
    // A cell whose answers could all be used up elsewhere before anyone picks it can't be won,
    // so keep looking. Some narrow family choices (lore and pro play with steals) have no grid
    // without such a cell: after a while the first grid found is used, so the lobby can still play.
    if (!canRunOut(cells.flat())) return grid;
    fallback ??= grid;
    if (attempt >= SAFE_GRID_ATTEMPTS) return fallback;
  }
  if (fallback) return fallback;
  throw new GridGenerationError(
    `No grid with at least ${minAnswers} answers per cell found in ${maxAttempts} attempts`,
  );
}
