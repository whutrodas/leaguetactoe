import { z } from "zod";

/**
 * Lore tags a champion can have: what kind of being it is, as opposed to where
 * it is from (that is the region). Add a value here before using it in
 * lore-tags.yaml; the loader rejects anything not listed.
 */
export const LORE_TAGS = ["yordle", "darkin", "vastayan", "undead", "golem", "spirit-god"] as const;
export const LoreTagSchema = z.enum(LORE_TAGS);
export type LoreTag = z.infer<typeof LoreTagSchema>;
