import type { Champion, LocalizedName } from "../schema/index.js";

/**
 * A champion as a client may see it: enough to search by name and show an
 * icon. No tags, release year or anything else that would reveal which
 * categories a champion belongs to.
 */
export interface ClientChampion {
  id: string;
  name: LocalizedName;
  icon: string;
}

/** What the server sends clients for the autocomplete. */
export interface ClientChampionList {
  /** Data Dragon patch, which also gives the icon URL. */
  version: string;
  champions: ClientChampion[];
}

export function toClientChampions(
  version: string,
  champions: readonly Champion[],
): ClientChampionList {
  return {
    version,
    champions: champions.map(({ id, name, icon }) => ({ id, name, icon })),
  };
}
