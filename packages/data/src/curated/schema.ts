import { z } from "zod";

/**
 * Runeterra regions a champion can belong to; a champion may list more than one.
 * "runeterra" marks a champion the Universe site lists as unaffiliated; it is a
 * category like any other region, and the champion also lists its origin
 * region when it has a clear one (e.g. Aatrox: runeterra, shurima).
 */
export const REGIONS = [
  "bandle-city",
  "bilgewater",
  "demacia",
  "freljord",
  "ionia",
  "ixtal",
  "noxus",
  "piltover",
  "runeterra",
  "shadow-isles",
  "shurima",
  "targon",
  "void",
  "zaun",
] as const;
export const RegionSchema = z.enum(REGIONS);
export type Region = z.infer<typeof RegionSchema>;

export const POSITIONS = ["top", "jungle", "mid", "bot", "support"] as const;
export const PositionSchema = z.enum(POSITIONS);
export type Position = z.infer<typeof PositionSchema>;

const unique = <T extends z.ZodType>(item: T) =>
  z
    .array(item)
    .min(1)
    .refine((list) => new Set(list).size === list.length, "No duplicates");

/** One champion's entry in curated-tags.yaml. */
export const CuratedEntrySchema = z.strictObject({
  regions: unique(RegionSchema),
  positions: unique(PositionSchema),
});
export type CuratedEntry = z.infer<typeof CuratedEntrySchema>;

/** The whole file: champion id to entry. */
export const CuratedFileSchema = z.record(z.string().min(1), CuratedEntrySchema);
