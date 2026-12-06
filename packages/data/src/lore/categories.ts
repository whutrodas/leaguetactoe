import { defineCategory, type Category } from "../schema/index.js";
import { LORE_TAGS } from "./schema.js";

/** One lore category per tag, e.g. "lore:yordle". */
export const LORE_CATEGORIES: readonly Category[] = LORE_TAGS.map((tag) =>
  defineCategory(
    { id: `lore:${tag}`, family: "lore", labelKey: `category.lore.${tag}` },
    (champion) => champion.tags.includes(`lore:${tag}`),
  ),
);
