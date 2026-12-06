import { parse } from "yaml";
import { z } from "zod";

/**
 * Loads a YAML file of `ChampionId: [tag, ...]` entries (kit tags, lore tags).
 * Tags must be in `tagSchema`, each list needs at least one tag with no
 * duplicates, and every key must be a real champion id. Champions may be left
 * out. Returns `<prefix>:<tag>` tags per champion id.
 */
export function parseTagFile<T extends z.ZodType<string>>(
  yamlText: string,
  championIds: Iterable<string>,
  options: { tagSchema: T; prefix: string; label: string },
): Record<string, string[]> {
  const fileSchema = z.record(
    z.string().min(1),
    z
      .array(options.tagSchema)
      .min(1)
      .refine((tags) => new Set(tags).size === tags.length, "No duplicate tags"),
  );
  const file = fileSchema.parse(parse(yamlText) ?? {});
  const known = new Set(championIds);

  const unknown = Object.keys(file).filter((id) => !known.has(id));
  if (unknown.length > 0) {
    throw new Error(`${options.label} name unknown champion ids: ${unknown.join(", ")}`);
  }

  return Object.fromEntries(
    Object.entries(file).map(([id, tags]) => [id, tags.map((tag) => `${options.prefix}:${tag}`)]),
  );
}
