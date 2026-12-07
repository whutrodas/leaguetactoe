import {
  CHAMPION_ROLES,
  defineCategory,
  type Category,
  type Champion,
  type ChampionRole,
} from "../schema/index.js";

/** Basic attack range at or below this counts as melee (matches the Champion schema docs). */
export const MELEE_MAX_RANGE = 200;

export interface ReleaseYearBucket {
  from: number;
  /** Last year in the bucket. Missing means open-ended: every later year matches too. */
  to?: number;
}

/**
 * Release-year buckets, oldest first, with no gaps or overlaps. The first three
 * years stay single because they have the most releases; later years are grouped
 * so each bucket has enough champions, and the last is open-ended so new years
 * need no code change.
 *
 * Boundaries are provisional until the wiki release-year data (#72) lands. After
 * the first public release, never move one: split the open bucket instead (close
 * it, e.g. 2020-2024, and add a new open one, 2025-plus).
 */
export const RELEASE_YEAR_BUCKETS: readonly ReleaseYearBucket[] = [
  { from: 2009, to: 2009 },
  { from: 2010, to: 2010 },
  { from: 2011, to: 2011 },
  { from: 2012, to: 2013 },
  { from: 2014, to: 2016 },
  { from: 2017, to: 2019 },
  { from: 2020 },
];

const attribute = (id: string, labelKey: string, predicate: (champion: Champion) => boolean) =>
  defineCategory({ id, family: "attributes", labelKey }, predicate);

const classCategory = (role: ChampionRole) =>
  attribute(`class:${role.toLowerCase()}`, `category.class.${role.toLowerCase()}`, (champion) =>
    champion.roles.includes(role),
  );

/** Id suffix of a bucket: "2011", "2012-2013" or "2020-plus". */
export function releaseYearBucketKey({ from, to }: ReleaseYearBucket): string {
  if (to === undefined) return `${from}-plus`;
  return to === from ? `${from}` : `${from}-${to}`;
}

const releaseYearCategory = (bucket: ReleaseYearBucket) => {
  const key = releaseYearBucketKey(bucket);
  return attribute(
    `year:${key}`,
    `category.year.${key}`,
    ({ releaseYear }) =>
      releaseYear >= bucket.from && (bucket.to === undefined || releaseYear <= bucket.to),
  );
};

/** Categories derived from Data Dragon (plus release year): class, range and release year. */
export const ATTRIBUTE_CATEGORIES: readonly Category[] = [
  ...CHAMPION_ROLES.map(classCategory),
  attribute(
    "range:melee",
    "category.range.melee",
    (champion) => champion.attackRange <= MELEE_MAX_RANGE,
  ),
  attribute(
    "range:ranged",
    "category.range.ranged",
    (champion) => champion.attackRange > MELEE_MAX_RANGE,
  ),
  ...RELEASE_YEAR_BUCKETS.map(releaseYearCategory),
];
