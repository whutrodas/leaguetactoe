import {
  DdragonChampionFileSchema,
  DdragonDatasetSchema,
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

/**
 * Downloads the English champion list for a patch and returns a validated,
 * deterministic dataset: champions sorted by id and no timestamps, so
 * re-running for the same patch gives identical output.
 */
export async function fetchDdragonDataset(
  options: FetchDdragonOptions = {},
): Promise<DdragonDataset> {
  const fetchFn = options.fetch ?? fetch;
  const version = options.version ?? (await getLatestVersion(fetchFn));

  const file = DdragonChampionFileSchema.parse(
    await getJson(fetchFn, `${BASE_URL}/cdn/${version}/data/en_US/champion.json`),
  );

  const champions = Object.values(file.data)
    .map((champion) => ({
      id: champion.id,
      key: champion.key,
      name: { en: champion.name },
      roles: champion.tags,
      resource: normalizeResource(champion.partype),
      attackRange: champion.stats.attackrange,
      icon: champion.image.full,
    }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  return DdragonDatasetSchema.parse({ version, champions });
}
