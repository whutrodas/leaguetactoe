import { parseTagFile } from "../curated/tag-file.js";
import { LoreTagSchema } from "./schema.js";

/**
 * Parses lore-tags.yaml and returns the tags per champion id, e.g.
 * { Teemo: ["lore:yordle"] }. Champions without a lore tag may be left out.
 * Throws on unknown tags or champion ids.
 */
export function parseLoreTags(
  yamlText: string,
  championIds: Iterable<string>,
): Record<string, string[]> {
  return parseTagFile(yamlText, championIds, {
    tagSchema: LoreTagSchema,
    prefix: "lore",
    label: "Lore tags",
  });
}
