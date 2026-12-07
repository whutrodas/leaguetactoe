import { z } from "zod";
import type { Champion } from "./champion.js";
import { NamespacedIdSchema } from "./ids.js";

export const CATEGORY_FAMILIES = ["attributes", "lore", "cosmetics", "pro-play", "kit"] as const;
export const CategoryFamilySchema = z.enum(CATEGORY_FAMILIES);
export type CategoryFamily = z.infer<typeof CategoryFamilySchema>;

/** Serializable part of a category (safe to send to clients). */
export const CategoryMetaSchema = z.object({
  /** Unique and stable, e.g. "region:demacia". */
  id: NamespacedIdSchema,
  family: CategoryFamilySchema,
  /** i18n key for the label shown in the grid header. */
  labelKey: z.string().min(1),
});
export type CategoryMeta = z.infer<typeof CategoryMetaSchema>;

/** A rule that decides whether a champion belongs to a category. */
export type ChampionPredicate = (champion: Champion) => boolean;

/**
 * A category is metadata plus a predicate. The predicate is code, so it is
 * never serialized: it stays on the server.
 */
export interface Category extends CategoryMeta {
  predicate: ChampionPredicate;
}

/** Builds a category and validates its metadata. */
export function defineCategory(meta: CategoryMeta, predicate: ChampionPredicate): Category {
  return { ...CategoryMetaSchema.parse(meta), predicate };
}

/** Strips the predicate, leaving only what a client may see. */
export function toCategoryMeta({ id, family, labelKey }: Category): CategoryMeta {
  return { id, family, labelKey };
}
