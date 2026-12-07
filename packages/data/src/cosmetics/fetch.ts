import { getJson } from "../http.js";
import {
  CdragonMetadataSchema,
  CdragonSkinLinesFileSchema,
  CdragonSkinsFileSchema,
  SkinDatasetSchema,
  type SkinDataset,
} from "./schema.js";

const BASE_URL = "https://raw.communitydragon.org";
const DATA_PATH = "plugins/rcp-be-lol-game-data/global/default/v1";

export interface FetchSkinsOptions {
  /** The champions to collect skins for: Data Dragon id and numeric key. */
  champions: readonly { id: string; key: string }[];
  /**
   * CommunityDragon patch, e.g. "16.23" (major.minor). Defaults to the latest
   * snapshot, recorded under its real patch number.
   */
  patch?: string;
  /** Injectable for tests. Defaults to the global fetch. */
  fetch?: typeof fetch;
}

/** "K/DA" -> "k-da", "Pool Party" -> "pool-party", "La Ilusión" -> "la-ilusion". Empty when nothing usable is left. */
export function slugify(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** The patch ("16.23") of CommunityDragon's latest snapshot, from its content-metadata.json. */
async function getLatestPatch(fetchFn: typeof fetch): Promise<string> {
  const { version } = CdragonMetadataSchema.parse(
    await getJson(fetchFn, `${BASE_URL}/latest/content-metadata.json`),
  );
  const patch = /^(\d+\.\d+)\./.exec(version)?.[1];
  if (!patch) throw new Error(`Unexpected CommunityDragon version "${version}"`);
  return patch;
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Downloads CommunityDragon's skins and skin lines and returns a validated,
 * deterministic dataset: for each named skin line, the champions with a skin in
 * it, plus the champions with a "Prestige" skin. Skins of champions that aren't
 * in `champions` are ignored. Everything is sorted, so re-running for the same
 * patch gives identical output.
 */
export async function fetchSkinDataset(options: FetchSkinsOptions): Promise<SkinDataset> {
  const fetchFn = options.fetch ?? fetch;
  const path = options.patch ?? "latest";
  const base = `${BASE_URL}/${path}/${DATA_PATH}`;
  const patch = options.patch ?? (await getLatestPatch(fetchFn));

  const [skins, lines] = await Promise.all([
    getJson(fetchFn, `${base}/skins.json`).then((json) => CdragonSkinsFileSchema.parse(json)),
    getJson(fetchFn, `${base}/skinlines.json`).then((json) =>
      CdragonSkinLinesFileSchema.parse(json),
    ),
  ]);

  // A skin id is the champion key * 1000 + the skin number.
  const idByKey = new Map(options.champions.map((champion) => [champion.key, champion.id]));
  const championsByLine = new Map<number, Set<string>>();
  const prestige = new Set<string>();

  for (const skin of Object.values(skins)) {
    const championId = idByKey.get(String(Math.floor(skin.id / 1000)));
    if (!championId) continue;
    if (skin.name.startsWith("Prestige ")) prestige.add(championId);
    for (const { id } of skin.skinLines ?? []) {
      if (!championsByLine.has(id)) championsByLine.set(id, new Set());
      championsByLine.get(id)!.add(championId);
    }
  }

  const skinLines = lines
    .map((line) => ({ ...line, slug: slugify(line.name), champions: championsByLine.get(line.id) }))
    .filter((line) => line.slug !== "" && line.champions !== undefined)
    .map(({ id, name, slug, champions }) => ({
      id,
      name,
      slug,
      championIds: [...champions!].sort(compare),
    }))
    .sort((a, b) => compare(a.slug, b.slug));

  return SkinDatasetSchema.parse({
    patch,
    skinLines,
    prestigeChampionIds: [...prestige].sort(compare),
  });
}
