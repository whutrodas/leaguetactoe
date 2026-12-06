import { z } from "zod";

/**
 * Ability tags a champion can have. A tag means a passive, basic ability or ultimate
 * does this. Add a value here before using it in kit-tags.yaml; the loader
 * rejects anything not listed.
 */
export const KIT_TAGS = [
  "dash-leap",
  "blink",
  "global-ult",
  "stealth",
  "untargetable",
  "shield",
  "heal",
  "revive",
] as const;
export const KitTagSchema = z.enum(KIT_TAGS);
export type KitTag = z.infer<typeof KitTagSchema>;

/** The whole file: champion id to its kit tags (no duplicates, at least one). */
export const KitFileSchema = z.record(
  z.string().min(1),
  z
    .array(KitTagSchema)
    .min(1)
    .refine((tags) => new Set(tags).size === tags.length, "No duplicate tags"),
);
