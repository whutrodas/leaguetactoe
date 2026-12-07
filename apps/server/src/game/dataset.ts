import { toClientChampions, type Category, type Champion, type GameData } from "@leaguetactoe/data";

/**
 * The game data plus a lookup for who belongs to which category, built once at
 * startup. This is the server-side dataset: it must never reach a client.
 */
export interface IndexedData {
  data: GameData;
  championIds: ReadonlySet<string>;
  /** Category id to the ids of its champions. */
  members: ReadonlyMap<string, ReadonlySet<string>>;
}

export function indexGameData(data: GameData): IndexedData {
  const members = new Map<string, ReadonlySet<string>>();
  for (const category of data.categories) {
    members.set(category.id, membersOf(category, data.champions));
  }
  return { data, championIds: new Set(data.champions.map((c) => c.id)), members };
}

function membersOf(category: Category, champions: readonly Champion[]): ReadonlySet<string> {
  return new Set(champions.filter(category.predicate).map((champion) => champion.id));
}

/** The engine's `MatchesCategory`. */
export const matcherFor =
  (indexed: IndexedData) =>
  (championId: string, categoryId: string): boolean =>
    indexed.members.get(categoryId)?.has(championId) ?? false;

/** The only champion data clients get. */
export const clientChampionList = (indexed: IndexedData) =>
  toClientChampions(indexed.data.version, indexed.data.champions);
