import { z } from "zod";
import { ChampionRoleSchema, LocalizedNameSchema } from "../schema/index.js";

/** https://ddragon.leagueoflegends.com/api/versions.json, newest patch first. */
export const DdragonVersionsSchema = z.array(z.string().min(1)).min(1);

/** The parts we use of cdn/<version>/data/<locale>/champion.json. Extra fields are ignored. */
export const DdragonChampionFileSchema = z.object({
  version: z.string().min(1),
  data: z.record(
    z.string(),
    z.object({
      id: z.string().min(1),
      key: z.string().regex(/^\d+$/),
      name: z.string().min(1),
      tags: z.array(ChampionRoleSchema).min(1),
      // Empty or "None" for champions without a resource; both normalized to "Manaless" on read.
      partype: z.string(),
      stats: z.object({ attackrange: z.number().int().positive() }),
      image: z.object({ full: z.string().min(1) }),
    }),
  ),
});
export type DdragonChampionFile = z.infer<typeof DdragonChampionFileSchema>;

/** Only the names from a non-English champion.json; everything else comes from en_US. */
export const DdragonNamesFileSchema = z.object({
  data: z.record(z.string(), z.object({ id: z.string().min(1), name: z.string().min(1) })),
});

/**
 * A champion as fetched from Data Dragon. It has no release year (Data Dragon
 * doesn't provide one) and no curated tags; those get merged in later to make
 * a full Champion.
 */
export const FetchedChampionSchema = z.object({
  id: z.string().min(1),
  /** Riot's numeric champion key, as a string. */
  key: z.string().regex(/^\d+$/),
  name: LocalizedNameSchema,
  roles: z.array(ChampionRoleSchema).min(1),
  resource: z.string().min(1),
  attackRange: z.number().int().positive(),
  icon: z.string().min(1),
});
export type FetchedChampion = z.infer<typeof FetchedChampionSchema>;

/** The dataset written to packages/data/data/ddragon-champions.json. */
export const DdragonDatasetSchema = z
  .object({
    /** Patch the data was fetched for, e.g. "16.23.1". */
    version: z.string().min(1),
    champions: z.array(FetchedChampionSchema).min(1),
  })
  .superRefine((dataset, ctx) => {
    const ids = new Set<string>();
    dataset.champions.forEach((champion, index) => {
      if (ids.has(champion.id)) {
        ctx.addIssue({
          code: "custom",
          message: `Duplicate champion id "${champion.id}"`,
          path: ["champions", index, "id"],
        });
      }
      ids.add(champion.id);
    });
  });
export type DdragonDataset = z.infer<typeof DdragonDatasetSchema>;
