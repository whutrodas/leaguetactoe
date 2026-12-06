import { defineCategory, type Category } from "../schema/index.js";
import { KIT_TAGS } from "./schema.js";

/** One kit category per tag, e.g. "kit:dash-leap". */
export const KIT_CATEGORIES: readonly Category[] = KIT_TAGS.map((tag) =>
  defineCategory({ id: `kit:${tag}`, family: "kit", labelKey: `category.kit.${tag}` }, (champion) =>
    champion.tags.includes(`kit:${tag}`),
  ),
);
