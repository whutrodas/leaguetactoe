import { z } from "zod";

/** CommunityDragon's content-metadata.json: the build a snapshot belongs to, e.g. "16.23.8418428+branch...". */
export const CdragonMetadataSchema = z.object({ version: z.string().min(1) });

/** The parts we use of CommunityDragon's v1/skins.json. Extra fields are ignored. */
export const CdragonSkinsFileSchema = z.record(
  z.string(),
  z.object({
    id: z.number().int(),
    name: z.string(),
    skinLines: z.array(z.object({ id: z.number().int() })).nullish(),
  }),
);

/** The parts we use of CommunityDragon's v1/skinlines.json. */
export const CdragonSkinLinesFileSchema = z.array(
  z.object({ id: z.number().int(), name: z.string() }),
);

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** A skin line (K/DA, Pool Party, ...) and the champions with a skin in it. */
export const SkinLineSchema = z.object({
  /** CommunityDragon's skin line id. */
  id: z.number().int(),
  name: z.string().min(1),
  /** Lowercase id used in tags and category ids, e.g. "k-da". */
  slug: z.string().regex(SLUG),
  /** Data Dragon champion ids, sorted. */
  championIds: z.array(z.string().min(1)).min(1),
});
export type SkinLine = z.infer<typeof SkinLineSchema>;

/** The dataset written to packages/data/data/skin-lines.json. */
export const SkinDatasetSchema = z
  .object({
    /** CommunityDragon patch the data was fetched for, e.g. "16.23". */
    patch: z.string().min(1),
    skinLines: z.array(SkinLineSchema),
    /** Champions with a prestige skin, sorted. */
    prestigeChampionIds: z.array(z.string().min(1)),
  })
  .superRefine((dataset, ctx) => {
    const seen = new Set<string>(["prestige", "worlds-winner"]);
    dataset.skinLines.forEach((line, index) => {
      if (seen.has(line.slug)) {
        ctx.addIssue({
          code: "custom",
          message: `Duplicate or reserved skin line slug "${line.slug}"`,
          path: ["skinLines", index, "slug"],
        });
      }
      seen.add(line.slug);
    });
  });
export type SkinDataset = z.infer<typeof SkinDatasetSchema>;
