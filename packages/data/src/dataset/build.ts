import { ATTRIBUTE_CATEGORIES } from "../categories/index.js";
import {
  buildSkinCategories,
  skinTags,
  SkinDatasetSchema,
  type SkinDataset,
} from "../cosmetics/index.js";
import { REGION_CATEGORIES, POSITION_CATEGORIES, parseCuratedTags } from "../curated/index.js";
import { DdragonDatasetSchema } from "../ddragon/index.js";
import { KIT_CATEGORIES, parseKitTags } from "../kit/index.js";
import { LORE_CATEGORIES, parseLoreTags } from "../lore/index.js";
import {
  ProPlayDatasetSchema,
  buildProPlayCategories,
  parseProPlayers,
  proPlayTags,
  type ProPlayDataset,
  type ProPlayer,
} from "../pro-play/index.js";
import { ChampionSchema, type Category, type Champion } from "../schema/index.js";

/** The text of every dataset file in `packages/data/data`. */
export interface DatasetFiles {
  ddragonJson: string;
  curatedTagsYaml: string;
  kitTagsYaml: string;
  loreTagsYaml: string;
  skinLinesJson: string;
  proPlayJson: string;
  proPlayersYaml: string;
}

/** Everything the server needs to run games. It stays on the server. */
export interface GameData {
  /** Data Dragon patch the champions are from. */
  version: string;
  champions: Champion[];
  categories: Category[];
}

/** Every category, in the order the game lists them. */
export function buildCategories(
  skins: SkinDataset,
  proPlay: ProPlayDataset,
  players: readonly ProPlayer[],
): Category[] {
  return [
    ...ATTRIBUTE_CATEGORIES,
    ...REGION_CATEGORIES,
    ...POSITION_CATEGORIES,
    ...KIT_CATEGORIES,
    ...LORE_CATEGORIES,
    ...buildSkinCategories(skins),
    ...buildProPlayCategories(proPlay, players),
  ];
}

/**
 * Builds the champions (with all their tags) and every category from the
 * dataset files. Throws if a file is malformed or doesn't match the champion
 * list, so bad data fails at startup, not mid-game.
 */
export function buildGameData(files: DatasetFiles): GameData {
  const ddragon = DdragonDatasetSchema.parse(JSON.parse(files.ddragonJson));
  const ids = ddragon.champions.map((champion) => champion.id);
  const skins = SkinDatasetSchema.parse(JSON.parse(files.skinLinesJson));
  const proPlay = ProPlayDatasetSchema.parse(JSON.parse(files.proPlayJson));
  const players = parseProPlayers(files.proPlayersYaml, ddragon.champions);

  const tagSets = [
    parseCuratedTags(files.curatedTagsYaml, ids),
    parseKitTags(files.kitTagsYaml, ids),
    parseLoreTags(files.loreTagsYaml, ids),
    skinTags(skins),
    proPlayTags(proPlay, players),
  ];

  const champions = ddragon.champions.map(({ key: _key, ...champion }) =>
    ChampionSchema.parse({
      ...champion,
      tags: tagSets.flatMap((tags) => tags[champion.id] ?? []),
    }),
  );

  const categories = buildCategories(skins, proPlay, players);

  const seen = new Set<string>();
  for (const { id } of categories) {
    if (seen.has(id)) throw new Error(`Duplicate category id "${id}"`);
    seen.add(id);
  }

  return { version: ddragon.version, champions, categories };
}
