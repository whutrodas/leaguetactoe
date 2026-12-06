import { parseTagFile } from "../curated/tag-file.js";
import { KitTagSchema } from "./schema.js";

/**
 * Parses kit-tags.yaml and returns the tags per champion id, e.g.
 * { Ezreal: ["kit:blink", "kit:global-ult"] }.
 *
 * Unlike the region/position file, not every champion needs an entry: a
 * champion with no listed tag simply has no kit tags. It throws if the file is
 * malformed, uses a tag that isn't in KIT_TAGS, or names a champion that
 * doesn't exist. `championIds` are the ids from the Data Dragon dataset.
 */
export function parseKitTags(
  yamlText: string,
  championIds: Iterable<string>,
): Record<string, string[]> {
  return parseTagFile(yamlText, championIds, {
    tagSchema: KitTagSchema,
    prefix: "kit",
    label: "Kit tags",
  });
}
