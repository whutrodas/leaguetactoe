import { DDRAGON_LOCALE, LOCALES, type Locale, type LocalizedName } from "../schema/index.js";
import {
  DdragonChampionFileSchema,
  DdragonDatasetSchema,
  DdragonNamesFileSchema,
  DdragonVersionsSchema,
  type DdragonDataset,
} from "./schema.js";

const BASE_URL = "https://ddragon.leagueoflegends.com";

export interface FetchDdragonOptions {
  /** Patch to fetch, e.g. "16.23.1". Defaults to the latest in versions.json. */
  version?: string;
  /** Injectable for tests. Defaults to the global fetch. */
  fetch?: typeof fetch;
}

async function getJson(fetchFn: typeof fetch, url: string): Promise<unknown> {
  let response: Response;
  try {
    response = await fetchFn(url);
  } catch (error) {
    // Node's fetch only says "fetch failed"; the real reason is in error.cause.
    const reason = error instanceof Error ? (error.cause ?? error.message) : error;
    throw new Error(`GET ${url} failed: ${String(reason)}`, { cause: error });
  }
  if (!response.ok) {
    throw new Error(`GET ${url} failed: ${response.status} ${response.statusText}`);
  }
  return response.json();
}

/**
 * Champions without a resource show up as "" (Bel'Veth) or "None" (Garen, Katarina,
 * Riven, Viego, Zac, Dr. Mundo). Both mean the same thing, so they share one value.
 */
function normalizeResource(partype: string): string {
  const resource = partype.trim();
  return resource === "" || resource === "None" ? "Manaless" : resource;
}

/** Resolves the newest patch from versions.json. */
export async function getLatestVersion(fetchFn: typeof fetch = fetch): Promise<string> {
  const versions = DdragonVersionsSchema.parse(
    await getJson(fetchFn, `${BASE_URL}/api/versions.json`),
  );
  return versions[0]!;
}

/** Champion names for one non-English locale, keyed by champion id. */
async function getLocaleNames(
  fetchFn: typeof fetch,
  version: string,
  locale: Locale,
): Promise<Map<string, string>> {
  const file = DdragonNamesFileSchema.parse(
    await getJson(
      fetchFn,
      `${BASE_URL}/cdn/${version}/data/${DDRAGON_LOCALE[locale]}/champion.json`,
    ),
  );
  return new Map(Object.values(file.data).map((champion) => [champion.id, champion.name]));
}

/**
 * Downloads the champion list for a patch (English for the stats, all 8
 * locales for the names) and returns a validated, deterministic dataset:
 * champions sorted by id and no timestamps, so re-running for the same patch
 * gives identical output. A champion missing from a locale falls back to its
 * English name.
 */
export async function fetchDdragonDataset(
  options: FetchDdragonOptions = {},
): Promise<DdragonDataset> {
  const fetchFn = options.fetch ?? fetch;
  const version = options.version ?? (await getLatestVersion(fetchFn));

  const file = DdragonChampionFileSchema.parse(
    await getJson(fetchFn, `${BASE_URL}/cdn/${version}/data/en_US/champion.json`),
  );

  const otherLocales = LOCALES.filter((locale) => locale !== "en");
  const localeNames = new Map(
    await Promise.all(
      otherLocales.map(
        async (locale) => [locale, await getLocaleNames(fetchFn, version, locale)] as const,
      ),
    ),
  );

  const champions = Object.values(file.data)
    .map((champion) => ({
      id: champion.id,
      key: champion.key,
      name: Object.fromEntries(
        LOCALES.map((locale) => [
          locale,
          locale === "en"
            ? champion.name
            : (localeNames.get(locale)?.get(champion.id) ?? champion.name),
        ]),
      ) as LocalizedName,
      roles: champion.tags,
      resource: normalizeResource(champion.partype),
      attackRange: champion.stats.attackrange,
      icon: champion.image.full,
    }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  return DdragonDatasetSchema.parse({ version, champions });
}
