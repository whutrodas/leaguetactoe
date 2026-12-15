import { defineCategory, type Category } from "../schema/index.js";
import type { ProPlayDataset, ProPlayer } from "./schema.js";

const worldsFinalTag = (year: number) => `pro:worlds-final:${year}`;
const playerTag = (slug: string) => `pro:player:${slug}`;

/**
 * Tags per champion id: "pro:worlds-final:<year>" for each recent Worlds final
 * it was played in and "pro:player:<slug>" for each player it is a signature
 * champion of.
 */
export function proPlayTags(
  dataset: ProPlayDataset,
  players: readonly ProPlayer[],
): Record<string, string[]> {
  const tags = new Map<string, string[]>();
  const add = (championId: string, tag: string) => {
    if (!tags.has(championId)) tags.set(championId, []);
    tags.get(championId)!.push(tag);
  };
  for (const { year, championIds } of dataset.worldsFinals) {
    for (const id of championIds) add(id, worldsFinalTag(year));
  }
  for (const { slug, championIds } of players) {
    for (const id of championIds) add(id, playerTag(slug));
  }
  return Object.fromEntries([...tags].sort(([a], [b]) => (a < b ? -1 : 1)));
}

const proCategory = (tag: string, labelKey: string): Category =>
  defineCategory({ id: tag, family: "pro-play", labelKey }, (champion) =>
    champion.tags.includes(tag),
  );

/** "Picked at the Worlds <year> final" for each recent final, and "<player>'s signature champs" for each player. */
export function buildProPlayCategories(
  dataset: ProPlayDataset,
  players: readonly ProPlayer[],
): Category[] {
  return [
    ...dataset.worldsFinals.map(({ year }) =>
      proCategory(worldsFinalTag(year), `category.pro.worlds-final.${year}`),
    ),
    ...players.map(({ slug }) => proCategory(playerTag(slug), `category.pro.player.${slug}`)),
  ];
}
