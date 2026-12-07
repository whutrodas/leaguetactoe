import { CATEGORY_FAMILIES, CategoryFamilySchema, type CategoryFamily } from "@leaguetactoe/shared";
import { z } from "zod";
import type { Champion } from "./champion.js";
import { NamespacedIdSchema } from "./ids.js";

// The family list lives in shared so the lobby protocol can use it too.
export { CATEGORY_FAMILIES, CategoryFamilySchema, type CategoryFamily };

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
