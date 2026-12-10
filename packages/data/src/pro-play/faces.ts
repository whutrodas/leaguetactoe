import type { CargoRow } from "./leaguepedia.js";

/** Where Leaguepedia keeps its uploaded images (Fandom's image host). */
export const FACE_HOST = "https://static.wikia.nocookie.net/lolesports_gamepedia_en/images";

const yearOf = (row: CargoRow): number => {
  const text = `${row.Tournament ?? ""} ${row.FileName ?? ""}`;
  const years = [...text.matchAll(/\b(20\d\d)\b/g)].map((m) => Number(m[1]));
  return years.length > 0 ? Math.max(...years) : 0;
};

/**
 * The newest photo of each player from Cargo's PlayerImages rows (Link is the
 * player's page, FileName the image), keyed by the page in lower case: Cargo
 * matches links case-insensitively and older photos often spell the page
 * differently ("PerkZ", "Perkz"). Newest is the latest year in the tournament
 * or file name; on a tie the later row wins.
 */
export function latestImageFiles(rows: readonly CargoRow[]): Map<string, string> {
  const best = new Map<string, { year: number; file: string }>();
  for (const row of rows) {
    const link = row.Link?.toLowerCase();
    const file = row.FileName;
    if (!link || !file) continue;
    const year = yearOf(row);
    const current = best.get(link);
    if (!current || year >= current.year) best.set(link, { year, file });
  }
  return new Map([...best].map(([link, { file }]) => [link, file]));
}

/**
 * The part of an image URL after "/images/", such as "3/31/Faker2014.jpg", from
 * the URL the MediaWiki API gives for a file. Null for any other host.
 */
export function imagePath(url: string): string | null {
  const match = new RegExp(`^${FACE_HOST.replace(/[.]/g, "\\.")}/(.+?)/revision/`).exec(url);
  return match?.[1] ?? null;
}
