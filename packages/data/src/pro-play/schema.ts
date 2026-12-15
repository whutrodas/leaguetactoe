import { z } from "zod";

const SLUG = /^[a-z0-9]+$/;

/**
 * One entry in pro-players.yaml: a pro player and their signature champions,
 * picked by hand. Each becomes a "<player>'s signature champs" category.
 */
export const ProPlayerConfigSchema = z.strictObject({
  /** Lowercase letters and digits, used in the tag, e.g. "faker" -> "pro:player:faker". */
  slug: z.string().regex(SLUG),
  /** Display name. */
  name: z.string().min(1),
  /** Leaguepedia page, when it isn't the display name (several players share one: "Bin (Chen Ze-Bin)"). */
  page: z.string().min(1).optional(),
  /** Champion names as players write them ("Kai'Sa", "Nunu & Willump") or Data Dragon ids. */
  champions: z.array(z.string().min(1)).min(1),
});
export type ProPlayerConfig = z.infer<typeof ProPlayerConfigSchema>;

export const ProPlayersFileSchema = z.array(ProPlayerConfigSchema).superRefine((players, ctx) => {
  const slugs = new Set<string>();
  players.forEach((player, index) => {
    if (slugs.has(player.slug)) {
      ctx.addIssue({
        code: "custom",
        message: `Duplicate player slug "${player.slug}"`,
        path: [index, "slug"],
      });
    }
    slugs.add(player.slug);
  });
});

/** A player with their champions resolved to Data Dragon ids. */
export interface ProPlayer {
  slug: string;
  name: string;
  championIds: string[];
}

/** The shape of a Cargo API response, success or error. */
export const CargoResponseSchema = z.union([
  z.object({ error: z.object({ code: z.string(), info: z.string().optional() }) }),
  z.object({
    cargoquery: z.array(z.object({ title: z.record(z.string(), z.string().nullable()) })),
  }),
]);

/** The champions played in the final of one year's Worlds. */
export const WorldsFinalSchema = z.object({
  year: z.number().int().min(2011),
  championIds: z.array(z.string().min(1)).min(1),
});

/** The dataset written to packages/data/data/pro-play.json by the Leaguepedia fetch. */
export const ProPlayDatasetSchema = z
  .object({
    worldsFinals: z.array(WorldsFinalSchema),
  })
  .superRefine((dataset, ctx) => {
    const years = new Set<number>();
    dataset.worldsFinals.forEach((entry, index) => {
      if (years.has(entry.year)) {
        ctx.addIssue({
          code: "custom",
          message: `Duplicate Worlds final ${entry.year}`,
          path: ["worldsFinals", index, "year"],
        });
      }
      years.add(entry.year);
    });
  });
export type ProPlayDataset = z.infer<typeof ProPlayDatasetSchema>;
