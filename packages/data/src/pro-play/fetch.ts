import type { CargoClient } from "./leaguepedia.js";
import { ProPlayDatasetSchema, type ProPlayDataset } from "./schema.js";

/** First year of Worlds (Season 1). */
export const FIRST_WORLDS_YEAR = 2011;

/** How many of the most recent Worlds finals become categories. */
export const WORLDS_FINALS_COUNT = 3;

/**
 * The year of the most recent Worlds that has finished. Worlds finals are
 * played by mid-November, so from December the current year counts; before
 * that, last year's. This moves forward on its own, and a Worlds still in
 * progress is never mistaken for a finished one.
 */
export function latestFinishedWorldsYear(now = new Date()): number {
  return now.getMonth() >= 11 ? now.getFullYear() : now.getFullYear() - 1;
}

/**
 * The last Worlds year to ask for, from a `--last-year=<year>` argument or,
 * without one, latestFinishedWorldsYear(). Throws on anything that isn't a
 * whole year from FIRST_WORLDS_YEAR to the current year.
 */
export function parseLastYear(args: readonly string[], now = new Date()): number {
  const currentYear = now.getFullYear();
  const arg = args.find((value) => value.startsWith("--last-year"));
  if (arg === undefined) return latestFinishedWorldsYear(now);
  const value = arg.startsWith("--last-year=") ? arg.slice("--last-year=".length) : "";
  const year = /^\d{4}$/.test(value) ? Number(value) : NaN;
  if (!(year >= FIRST_WORLDS_YEAR && year <= currentYear)) {
    throw new Error(
      `--last-year must be a year from ${FIRST_WORLDS_YEAR} to ${currentYear}, e.g. --last-year=${currentYear} (got "${arg}")`,
    );
  }
  return year;
}

/** Leaguepedia page that Worlds games hang off. Subpages (play-ins, main event) share its prefix. */
export function worldsPagePrefix(year: number): string {
  if (year >= 2014) return `${year} Season World Championship`;
  return `Season ${year - 2010} World Championship`;
}

/** Lowercase letters and digits only: "Bel'Veth" and "belveth" compare equal. */
export function normalizeChampionName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * A lookup from any spelling of a champion (Data Dragon id or English name,
 * ignoring case and punctuation) to its Data Dragon id.
 */
export function championIdLookup(
  champions: readonly { id: string; name: { en: string } }[],
): (name: string) => string | undefined {
  const idByName = new Map<string, string>();
  for (const champion of champions) {
    idByName.set(normalizeChampionName(champion.id), champion.id);
    idByName.set(normalizeChampionName(champion.name.en), champion.id);
  }
  return (name) => idByName.get(normalizeChampionName(name));
}

export interface FetchProPlayOptions {
  client: CargoClient;
  /** Data Dragon champions, used to turn Leaguepedia's champion names into ids. */
  champions: readonly { id: string; name: { en: string } }[];
  /** Year of the most recent final to include; the WORLDS_FINALS_COUNT years up to it are used. */
  lastYear: number;
  /**
   * The dataset from the last run. Finals it already has are finished and
   * never change, so they are reused; only missing years are asked for. Leave
   * out to fetch everything.
   */
  previous?: ProPlayDataset;
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** A Cargo string literal: single quotes, with quotes inside doubled. */
const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;

/**
 * Builds the pro-play dataset from Leaguepedia: the champions played in each
 * of the last WORLDS_FINALS_COUNT Worlds finals, across every game of the
 * final series. The final is the match (series) of the last game played at
 * that year's Worlds. Finals already in `previous` are reused, so a normal run
 * costs nothing until a new Worlds has finished; otherwise it costs two
 * requests: one for the games, one for the champions in the final series. Output is sorted and has no timestamps, so
 * the same source data gives the same file. Fails if a year has no games or a
 * champion name has no Data Dragon match.
 */
export async function fetchProPlayDataset(options: FetchProPlayOptions): Promise<ProPlayDataset> {
  const { client, champions, lastYear, previous } = options;
  const toId = championIdLookup(champions);
  const allYears = Array.from({ length: WORLDS_FINALS_COUNT }, (_, i) => lastYear - i)
    .filter((year) => year >= FIRST_WORLDS_YEAR)
    .sort((a, b) => a - b);
  const known = new Map(previous?.worldsFinals.map((final) => [final.year, final]));
  const years = allYears.filter((year) => !known.has(year));
  const finals = (fetched: Map<number, Set<string>>) =>
    ProPlayDatasetSchema.parse({
      worldsFinals: allYears.map(
        (year) => known.get(year) ?? { year, championIds: [...fetched.get(year)!].sort(compare) },
      ),
    });
  if (years.length === 0) return finals(new Map());
  const prefixes = years.map((year) => ({ year, prefix: worldsPagePrefix(year) }));

  const games = await client.query({
    tables: "ScoreboardGames",
    fields: "OverviewPage,MatchId,DateTime_UTC=PlayedAt",
    where: prefixes.map(({ prefix }) => `OverviewPage LIKE ${quote(`${prefix}%`)}`).join(" OR "),
    order_by: "DateTime_UTC DESC,MatchId",
  });
  const finalByYear = new Map<number, { matchId: string; date: string }>();
  for (const { OverviewPage: page, MatchId: matchId, PlayedAt: date } of games) {
    if (!page || !matchId || !date) continue;
    const match = prefixes.find(({ prefix }) => page.startsWith(prefix));
    if (!match) continue;
    const current = finalByYear.get(match.year);
    if (!current || date > current.date) finalByYear.set(match.year, { matchId, date });
  }
  const missing = years.filter((year) => !finalByYear.has(year));
  if (missing.length > 0) {
    throw new Error(`No Worlds games found on Leaguepedia for ${missing.join(", ")}`);
  }

  const yearByMatch = new Map([...finalByYear].map(([year, { matchId }]) => [matchId, year]));
  const rows = await client.query({
    tables: "ScoreboardPlayers",
    fields: "MatchId,Champion",
    where: `MatchId IN (${[...yearByMatch.keys()].map(quote).join(",")})`,
    group_by: "MatchId,Champion",
    order_by: "MatchId,Champion",
  });
  const idsByYear = new Map<number, Set<string>>(years.map((year) => [year, new Set()]));
  const unknownNames = new Set<string>();
  for (const { MatchId: matchId, Champion: name } of rows) {
    const year = matchId ? yearByMatch.get(matchId) : undefined;
    if (year === undefined || !name) continue;
    const id = toId(name);
    if (id) idsByYear.get(year)!.add(id);
    else unknownNames.add(name);
  }
  if (unknownNames.size > 0) {
    throw new Error(
      `Champion names with no Data Dragon match: ${[...unknownNames].sort().join(", ")}`,
    );
  }

  return finals(idsByYear);
}
