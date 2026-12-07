import { defineCategory, type Category, type CategoryFamily } from "../schema/index.js";
import { POSITIONS, REGIONS } from "./schema.js";

const tagCategory = (
  family: CategoryFamily,
  namespace: "region" | "position",
  value: string,
): Category =>
  defineCategory(
    { id: `${namespace}:${value}`, family, labelKey: `category.${namespace}.${value}` },
    (champion) => champion.tags.includes(`${namespace}:${value}`),
  );

/** One lore category per region, including "runeterra" (unaffiliated champions). */
export const REGION_CATEGORIES: readonly Category[] = REGIONS.map((region) =>
  tagCategory("lore", "region", region),
);

/** One attributes category per lane. */
export const POSITION_CATEGORIES: readonly Category[] = POSITIONS.map((position) =>
  tagCategory("attributes", "position", position),
);
