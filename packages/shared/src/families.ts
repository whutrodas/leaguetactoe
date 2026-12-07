import { z } from "zod";

/** The category families a lobby can switch on or off. */
export const CATEGORY_FAMILIES = ["attributes", "lore", "cosmetics", "pro-play", "kit"] as const;
export const CategoryFamilySchema = z.enum(CATEGORY_FAMILIES);
export type CategoryFamily = z.infer<typeof CategoryFamilySchema>;

/**
 * Fewest category families a lobby can enable. A single family is either too
 * narrow to be fun (skins only) or can't make a grid at all (lore alone, whose
 * regions don't overlap; kit alone with steals on).
 */
export const MIN_CATEGORY_FAMILIES = 2;
