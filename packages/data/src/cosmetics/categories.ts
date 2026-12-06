import { defineCategory, type Category } from "../schema/index.js";
import type { SkinDataset } from "./schema.js";

/**
 * Only this many skin lines become categories: the ones with the most
 * champions (ties go to the older line, the one with the lower CommunityDragon id). Smaller lines would have
 * too few answers for a grid cell.
 */
export const MAX_SKIN_LINE_CATEGORIES = 10;

/**
 * Skin lines that never become categories even when they are big. "Legacy" is
 * Riot's bucket for retired skins, not a theme players could name.
 */
export const EXCLUDED_SKIN_LINES: readonly string[] = ["legacy"];

export const PRESTIGE_TAG = "skin:prestige";
export const WORLDS_WINNER_TAG = "skin:worlds-winner";

/** The "World Champions: 2011", ... skin lines: one per year, for the Worlds-winning team. */
const WORLDS_WINNER_LINE = /^world-champions-\d{4}$/;

/**
 * The skin lines that become categories: the most populated ones, biggest
 * first. Worked out from the dataset every time, so refreshing the dataset is
 * enough: a line that grows past the 10th takes its place.
 */
export function usableSkinLines(dataset: SkinDataset) {
  return dataset.skinLines
    .filter((line) => !EXCLUDED_SKIN_LINES.includes(line.slug))
    .sort((a, b) => b.championIds.length - a.championIds.length || a.id - b.id)
    .slice(0, MAX_SKIN_LINE_CATEGORIES);
}

/**
 * Tags per champion id: "skin:<line slug>" for each of the most populated skin lines the
 * champion has a skin in, "skin:worlds-winner" if it has a skin from any
 * "World Champions" line, and "skin:prestige" if it has a prestige skin.
 */
export function skinTags(dataset: SkinDataset): Record<string, string[]> {
  const tags = new Map<string, string[]>();
  const add = (championId: string, tag: string) => {
    if (!tags.has(championId)) tags.set(championId, []);
    tags.get(championId)!.push(tag);
  };
  for (const line of usableSkinLines(dataset)) {
    for (const championId of line.championIds) add(championId, `skin:${line.slug}`);
  }
  const worldsWinners = new Set(
    dataset.skinLines
      .filter((line) => WORLDS_WINNER_LINE.test(line.slug))
      .flatMap((line) => line.championIds),
  );
  for (const championId of worldsWinners) add(championId, WORLDS_WINNER_TAG);
  for (const championId of dataset.prestigeChampionIds) add(championId, PRESTIGE_TAG);
  return Object.fromEntries([...tags].sort(([a], [b]) => (a < b ? -1 : 1)));
}

const skinCategory = (slug: string): Category =>
  defineCategory(
    { id: `skin:${slug}`, family: "cosmetics", labelKey: `category.skin.${slug}` },
    (champion) => champion.tags.includes(`skin:${slug}`),
  );

/** "Has a prestige skin", "Has a Worlds winner skin" plus one "Has a <line> skin" category for each of the most populated skin lines. */
export function buildSkinCategories(dataset: SkinDataset): Category[] {
  return [
    skinCategory("prestige"),
    skinCategory("worlds-winner"),
    ...usableSkinLines(dataset).map((line) => skinCategory(line.slug)),
  ];
}
