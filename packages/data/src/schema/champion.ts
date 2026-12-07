import { z } from "zod";
import { NamespacedIdSchema } from "./ids.js";
import type { Locale } from "./locale.js";

/** Champion roles as reported by Data Dragon (`tags`). */
export const CHAMPION_ROLES = [
  "Assassin",
  "Fighter",
  "Mage",
  "Marksman",
  "Support",
  "Tank",
] as const;
export const ChampionRoleSchema = z.enum(CHAMPION_ROLES);
export type ChampionRole = z.infer<typeof ChampionRoleSchema>;

const NameSchema = z.string().min(1);

/**
 * Names per locale. English is required (it is the fallback); the other
 * locales are optional until they are fetched. Unknown keys are rejected.
 */
export const LocalizedNameSchema = z.strictObject({
  en: NameSchema,
  ko: NameSchema.optional(),
  zh: NameSchema.optional(),
  ja: NameSchema.optional(),
  fr: NameSchema.optional(),
  es: NameSchema.optional(),
  pt: NameSchema.optional(),
  tr: NameSchema.optional(),
} satisfies Record<Locale, z.ZodType>);
export type LocalizedName = z.infer<typeof LocalizedNameSchema>;

/**
 * Namespaced tags used by category predicates. Curated and fetched data both
 * end up here, e.g. "region:demacia", "position:top", "kit:dash-leap", "lore:yordle",
 * "skin:kda", "pro:player:faker".
 */
export const ChampionTagSchema = NamespacedIdSchema;

export const ChampionSchema = z.object({
  /** Data Dragon id, e.g. "MonkeyKing" (Wukong). Stable and locale independent. */
  id: z.string().min(1),
  name: LocalizedNameSchema,
  roles: z.array(ChampionRoleSchema).min(1),
  /** Resource type (Data Dragon `partype`), e.g. "Mana", "Energy", "Manaless". */
  resource: z.string().min(1),
  /** Basic attack range; <= 200 is treated as melee by the range categories. */
  attackRange: z.number().int().positive(),
  releaseYear: z.number().int().min(2009).max(2100),
  /** Icon file name from Data Dragon, e.g. "Ahri.png". */
  icon: z.string().min(1),
  tags: z.array(ChampionTagSchema).default([]),
});
export type Champion = z.infer<typeof ChampionSchema>;

export const ChampionListSchema = z.array(ChampionSchema).superRefine((list, ctx) => {
  const seen = new Set<string>();
  list.forEach((champion, index) => {
    if (seen.has(champion.id)) {
      ctx.addIssue({
        code: "custom",
        message: `Duplicate champion id "${champion.id}"`,
        path: [index, "id"],
      });
    }
    seen.add(champion.id);
  });
});
