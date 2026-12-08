import {
  CHAMPION_ROLES,
  defineCategory,
  type Category,
  type Champion,
  type ChampionRole,
} from "../schema/index.js";

/** Basic attack range at or below this counts as melee (matches the Champion schema docs). */
export const MELEE_MAX_RANGE = 200;

const attribute = (id: string, labelKey: string, predicate: (champion: Champion) => boolean) =>
  defineCategory({ id, family: "attributes", labelKey }, predicate);

const classCategory = (role: ChampionRole) =>
  attribute(`class:${role.toLowerCase()}`, `category.class.${role.toLowerCase()}`, (champion) =>
    champion.roles.includes(role),
  );

/** Categories derived from Data Dragon: class and range. */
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
];
