import { useEffect, useState } from "react";
import { SERVER_URL } from "./connection.js";

export interface Champion {
  id: string;
  name: Record<string, string>;
  icon: string;
}

export interface ChampionList {
  version: string;
  champions: Champion[];
}

/** Lower-case, accents removed: "Kai'Sa" and "kaisa" and "KAISA" all match. */
export function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
}

/** A champion's name in `language`, falling back to English and then to its id. */
export const championName = (champion: Champion, language: string): string =>
  champion.name[language] ?? champion.name.en ?? champion.id;

/**
 * Champions whose name (in the player's language or English) matches `query`,
 * names that start with the query first, then names that contain it.
 */
export function searchChampions(
  champions: readonly Champion[],
  query: string,
  language: string,
  limit = 8,
): Champion[] {
  const wanted = normalize(query);
  if (!wanted) return [];
  const starts: Champion[] = [];
  const contains: Champion[] = [];
  for (const champion of champions) {
    const names = [championName(champion, language), champion.name.en ?? ""].map(normalize);
    if (names.some((name) => name.startsWith(wanted))) starts.push(champion);
    else if (names.some((name) => name.includes(wanted))) contains.push(champion);
  }
  return [...starts, ...contains].slice(0, limit);
}

export const iconUrl = (version: string, icon: string): string =>
  `https://ddragon.leagueoflegends.com/cdn/${version}/img/champion/${icon}`;

/** Loading-screen art (308x560). It is not tied to a patch version. */
export const loadingArtUrl = (id: string): string =>
  `https://ddragon.leagueoflegends.com/cdn/img/champion/loading/${id}_0.jpg`;

let cached: Promise<ChampionList> | null = null;

/** Loads the champion list once. A failed load is retried on the next call. */
export function loadChampions(): Promise<ChampionList> {
  cached ??= fetch(`${SERVER_URL}/champions`)
    .then((response) => {
      if (!response.ok) throw new Error(`Champion list: ${response.status}`);
      return response.json() as Promise<ChampionList>;
    })
    .catch((error: unknown) => {
      cached = null;
      throw error;
    });
  return cached;
}

export function useChampions(): ChampionList | null {
  const [list, setList] = useState<ChampionList | null>(null);
  useEffect(() => {
    let current = true;
    loadChampions().then(
      (loaded) => current && setList(loaded),
      () => {},
    );
    return () => {
      current = false;
    };
  }, []);
  return list;
}
