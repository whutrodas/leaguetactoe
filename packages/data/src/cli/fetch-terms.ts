/*
 * Usage: npm run fetch:terms -w @leaguetactoe/data
 *
 * Fills the class and skin line labels of the web app's translations with
 * Riot's own words: classes from Data Dragon's language files, skin line names
 * from Community Dragon's mirror of the game client data. Everything else in
 * the translation files is left alone.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DdragonDatasetSchema,
  applyLabels,
  parseTerms,
  termLabels,
  type SkinLineRef,
} from "../index.js";
import { getJson } from "../http.js";
import { loadGameData } from "../dataset/load.js";

/** Our language codes with the locale names Riot uses for them. */
const LOCALES = {
  ko: "ko_KR",
  zh: "zh_CN",
  ja: "ja_JP",
  fr: "fr_FR",
  es: "es_ES",
  pt: "pt_BR",
  tr: "tr_TR",
} as const;

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = resolve(here, "../../data");
const i18nDir = resolve(here, "../../../../apps/web/src/i18n");
const CDRAGON = "https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global";

const terms = async (ddragonVersion: string, ddragonLocale: string, cdragonLocale: string) =>
  parseTerms(
    await getJson(
      fetch,
      `https://ddragon.leagueoflegends.com/cdn/${ddragonVersion}/data/${ddragonLocale}/language.json`,
    ),
    await getJson(fetch, `${CDRAGON}/${cdragonLocale}/v1/skinlines.json`),
  );

try {
  const { version } = DdragonDatasetSchema.parse(
    JSON.parse(readFileSync(resolve(dataDir, "ddragon-champions.json"), "utf8")),
  );
  const skinLinesFile = JSON.parse(readFileSync(resolve(dataDir, "skin-lines.json"), "utf8")) as {
    skinLines: { id: number; name: string; slug: string }[];
  };
  // The skin line categories the game really uses.
  const used = new Set(
    loadGameData()
      .categories.filter((c) => c.family === "cosmetics")
      .map((c) => c.id.replace(/^skin:/, "")),
  );
  const refs: SkinLineRef[] = skinLinesFile.skinLines
    .filter((l) => used.has(l.slug))
    .map(({ slug, id, name }) => ({ slug, id, name }));

  const english = await terms(version, "en_US", "default");
  let problems = 0;
  for (const [language, locale] of Object.entries(LOCALES)) {
    const localized = await terms(version, locale, locale.toLowerCase());
    const { labels, missing, renamed } = termLabels(language, localized, english, refs);
    const path = resolve(i18nDir, `${language}.json`);
    const next = applyLabels(
      JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>,
      labels,
    );
    writeFileSync(path, `${JSON.stringify(next, null, 2)}\n`);
    console.log(`${language}: ${Object.keys(labels).length} labels from Riot (${locale})`);
    if (missing.length) console.warn(`  no Riot name, kept as is: ${missing.join(", ")}`);
    if (renamed.length) {
      problems += 1;
      console.warn(`  skin line id now has another name, check: ${renamed.join(", ")}`);
    }
  }
  if (problems > 0) process.exitCode = 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
