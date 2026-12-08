import { loadGameData, type Champion } from "@leaguetactoe/data";
import en from "../../web/src/i18n/en.json" with { type: "json" };

/**
 * The test plays the real game, so it needs to know which champions fit a
 * cell. The page only shows category labels, so each label is turned back into
 * its category with the English translations, and the server's own dataset
 * (the same files the server loads) says who belongs to it.
 */
const data = loadGameData();

function labelToKey(): Map<string, string> {
  const labels = new Map<string, string>();
  const walk = (node: unknown, path: string[]) => {
    if (typeof node === "string") labels.set(node, path.join("."));
    else for (const [key, value] of Object.entries(node as object)) walk(value, [...path, key]);
  };
  walk((en as { category: object }).category, ["category"]);
  return labels;
}
const keyByLabel = labelToKey();

export function championsFor(rowLabel: string, colLabel: string): Champion[] {
  const categoryFor = (label: string) => {
    const key = keyByLabel.get(label);
    const category = data.categories.find((c) => c.labelKey === key);
    if (!category) throw new Error(`No category for label "${label}"`);
    return category;
  };
  const row = categoryFor(rowLabel);
  const col = categoryFor(colLabel);
  return data.champions.filter((c) => row.predicate(c) && col.predicate(c));
}

/** Picks one champion per cell, all different, or throws if that is impossible. */
export function distinctPicks(options: Champion[][]): Champion[] {
  const chosen: Champion[] = [];
  const search = (index: number): boolean => {
    if (index === options.length) return true;
    for (const champion of options[index] ?? []) {
      if (chosen.some((c) => c.id === champion.id)) continue;
      chosen.push(champion);
      if (search(index + 1)) return true;
      chosen.pop();
    }
    return false;
  };
  if (!search(0)) throw new Error("No distinct champions for these cells");
  return chosen;
}

/**
 * A champion that does not fit the cell, to lose a turn on purpose. It must not
 * be one of `avoid` (champions already claimed): the picker greys out a used
 * champion and won't pick it, so the miss would never be sent.
 */
export function wrongFor(rowLabel: string, colLabel: string, avoid: Champion[] = []): Champion {
  const skip = new Set([...championsFor(rowLabel, colLabel), ...avoid].map((c) => c.id));
  const champion = data.champions.find((c) => !skip.has(c.id));
  if (!champion) throw new Error("Every champion fits");
  return champion;
}
