import { z } from "zod";

/** Data Dragon's language file keys for the champion classes, by the class slug the game uses. */
export const CLASS_TERM_KEYS = {
  assassin: "Assassin",
  fighter: "Fighter",
  mage: "Mage",
  marksman: "Marksman",
  support: "Support",
  tank: "Tank",
} as const;

/**
 * The word for "skin" in the label of a skin line category, which Riot's data
 * doesn't have. `{{line}}` is replaced by the line's own name from Riot.
 * Languages without an entry here are not filled in.
 */
export const SKIN_LABEL_TEMPLATES: Record<string, string> = {
  ko: "{{line}} 스킨",
  zh: "{{line}}皮肤",
  ja: "{{line}}スキン",
  fr: "Skin {{line}}",
  es: "Aspecto {{line}}",
  pt: "Skin {{line}}",
  tr: "{{line}} görünümü",
};

/** Data Dragon `language.json`: UI words for one language. */
export const DdragonLanguageSchema = z.object({ data: z.record(z.string(), z.string()) });

/** Community Dragon `skinlines.json`: the skin lines of one language. */
export const SkinLinesSchema = z.array(z.object({ id: z.number(), name: z.string() }));

export interface RiotTerms {
  /** Class slug to the class name, for example `marksman` to "Tireur". */
  classes: Record<string, string>;
  /** Skin line id to the line's name. */
  skinLines: Map<number, string>;
}

/** Reads the two Riot files of one language. Throws if a class is missing. */
export function parseTerms(languageJson: unknown, skinLinesJson: unknown): RiotTerms {
  const { data } = DdragonLanguageSchema.parse(languageJson);
  const classes: Record<string, string> = {};
  for (const [slug, key] of Object.entries(CLASS_TERM_KEYS)) {
    const name = data[key];
    if (!name) throw new Error(`Data Dragon language file has no "${key}"`);
    classes[slug] = name;
  }
  const skinLines = new Map(SkinLinesSchema.parse(skinLinesJson).map((l) => [l.id, l.name]));
  return { classes, skinLines };
}

export interface SkinLineRef {
  /** The category's slug: `category.skin.<slug>`. */
  slug: string;
  id: number;
  /** The line's English name in our own data, checked against Riot's. */
  name: string;
}

/**
 * The label changes a language gets from Riot's terms, as a flat map of
 * `category.class.*` and `category.skin.*` keys. A skin line Riot has no name
 * for in this language is left out (and listed in `missing`).
 */
export function termLabels(
  language: string,
  terms: RiotTerms,
  english: RiotTerms,
  skinLines: readonly SkinLineRef[],
): { labels: Record<string, string>; missing: string[]; renamed: string[] } {
  const labels: Record<string, string> = {};
  const missing: string[] = [];
  const renamed: string[] = [];
  for (const [slug, name] of Object.entries(terms.classes)) {
    labels[`category.class.${slug}`] = name;
  }
  const template = SKIN_LABEL_TEMPLATES[language];
  for (const line of skinLines) {
    // The id must still be the line we mean, or the translation is for something else.
    if (english.skinLines.get(line.id) !== line.name) {
      renamed.push(`${line.slug} (${line.id})`);
      continue;
    }
    const name = terms.skinLines.get(line.id);
    if (!name || !template) missing.push(line.slug);
    else labels[`category.skin.${line.slug}`] = template.replace("{{line}}", name);
  }
  return { labels, missing, renamed };
}

/**
 * Sets flat dotted keys inside a nested translation file. A key may be new (a
 * skin line the data refresh just added), but its group must already exist.
 */
export function applyLabels(
  file: Record<string, unknown>,
  labels: Record<string, string>,
): Record<string, unknown> {
  const copy = structuredClone(file);
  for (const [key, text] of Object.entries(labels)) {
    const path = key.split(".");
    const leaf = path.pop() as string;
    let node = copy as Record<string, unknown>;
    for (const part of path) {
      const next = node[part];
      if (typeof next !== "object" || next === null) {
        throw new Error(`Translation file has no group for ${key}`);
      }
      node = next as Record<string, unknown>;
    }
    if (leaf in node && typeof node[leaf] !== "string") {
      throw new Error(`Translation file has a group, not a text, at ${key}`);
    }
    node[leaf] = text;
  }
  return copy;
}
