import { parse } from "yaml";
import { CuratedFileSchema } from "./schema.js";

/**
 * Parses curated-tags.yaml and returns the tags per champion id, e.g.
 * { Ahri: ["region:ionia", "position:mid"] }.
 *
 * It throws if the file is malformed, names a champion that doesn't exist, or
 * leaves a champion out, so a typo or a new champion can't slip through quietly.
 * `championIds` are the ids from the Data Dragon dataset.
 */
export function parseCuratedTags(
  yamlText: string,
  championIds: Iterable<string>,
): Record<string, string[]> {
  const file = CuratedFileSchema.parse(parse(yamlText));
  const known = new Set(championIds);

  const unknown = Object.keys(file).filter((id) => !known.has(id));
  if (unknown.length > 0) {
    throw new Error(`Curated tags name unknown champion ids: ${unknown.join(", ")}`);
  }
  const missing = [...known].filter((id) => !(id in file));
  if (missing.length > 0) {
    throw new Error(`Curated tags are missing champions: ${missing.join(", ")}`);
  }

  return Object.fromEntries(
    Object.entries(file).map(([id, { regions, positions }]) => [
      id,
      [...regions.map((region) => `region:${region}`), ...positions.map((p) => `position:${p}`)],
    ]),
  );
}
