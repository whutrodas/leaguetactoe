import { useState } from "react";
import bloodMoonIcon from "../../assets/category-icons/blood-moon.svg";
import blinkIcon from "../../assets/category-icons/blink.svg";
import dashIcon from "../../assets/category-icons/dash.svg";
import dayJobIcon from "../../assets/category-icons/day-job.svg";
import globeIcon from "../../assets/category-icons/globe.svg";
import healIcon from "../../assets/category-icons/heal.svg";
import prestigeIcon from "../../assets/category-icons/prestige.svg";
import reviveIcon from "../../assets/category-icons/revive.svg";
import shieldIcon from "../../assets/category-icons/shield.svg";
import stealthIcon from "../../assets/category-icons/stealth.svg";
import untargetableIcon from "../../assets/category-icons/untargetable.svg";
import { proFaceUrl } from "../../lib/proFaces.js";

interface Glyph {
  /** SVG path data, drawn as a 1.8px outline on a 24px grid. */
  d: string;
  /** Filled dots, for marks that are too small to outline. */
  dots?: [number, number][];
  /** Filled shapes, such as a figure's head. */
  solid?: string;
  /** Thick 3px strokes, for a figure's body and limbs so it is not a stick figure. */
  bold?: string;
  dashed?: boolean;
}

const SHIELD = "M12 3l7 3v5.5c0 4.5-3 7.5-7 9.5-4-2-7-5-7-9.5V6z";
const LEAF = "M5 19C5 10 10 5 19 5c0 9-4 14-14 14zM5 19l8-8";
const FLAME = "M12 3c1 3.5 5 5 5 9.2a5 5 0 01-10 0c0-2 1-3.2 2-4.2 0 2 1 3 2 3-.6-3 0-5.6 1-8z";
const CROSSHAIR =
  "M12 4a8 8 0 100 16 8 8 0 000-16zM12 9a3 3 0 100 6 3 3 0 000-6zM12 2v3M12 19v3M2 12h3M19 12h3";
const GLOBE = "M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18";
const EYE = "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z";
const SPARK = "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 17v4M17 19h4";
const TROPHY =
  "M8 4h8v5a4 4 0 01-8 0zM8 6H4v1a3 3 0 003 3M16 6h4v1a3 3 0 01-3 3M12 13v4M8 20h8M10 17h4";
/** The map's outline with one lane (or the jungle) drawn inside it. */
const lane = (inside: string, dots?: [number, number][]): Glyph => ({
  d: "M4 4h16v16H4z" + inside,
  dots,
});

/** Icons by category, keyed by the label key without its "category." prefix. */
const GLYPHS: Record<string, Glyph> = {
  "class.assassin": { d: "M5 19L17 7M17 7l2-4-4 2zM5 19l-1 2 2-1M8 16l3 3" },
  "class.fighter": { d: "M5 5l10 10M5 5v4M5 5h4M19 5L9 15M19 5v4M19 5h-4M4 20l3-3M20 20l-3-3" },
  "class.mage": { d: FLAME },
  "class.marksman": { d: CROSSHAIR },
  "class.support": { d: "M12 20s-7-4.4-7-10a4 4 0 017-2.6A4 4 0 0119 10c0 5.6-7 10-7 10z" },
  "class.tank": { d: SHIELD + "M12 7v9M8 11h8" },
  "range.melee": { d: "M3 12h7M7 9l3 3-3 3M21 12h-7M17 9l-3 3 3 3" },
  "range.ranged": { d: "M4 20L17 7M17 7h-6M17 7v6", dots: [[19, 19]] },
  "position.top": lane("M8 16V8h8"),
  "position.jungle": lane("", [
    [9, 9],
    [15, 15],
  ]),
  "position.mid": lane("M8 16l8-8"),
  "position.bot": lane("M8 16h8V8"),
  "position.support": lane("M8 16h8V8", [[12.5, 12.5]]),
  "region.demacia": { d: SHIELD },
  "region.noxus": { d: "M12 3v13M8 16h8M12 16v5" },
  "region.ionia": { d: LEAF },
  "region.freljord": {
    d: "M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9M9.5 4.5L12 7l2.5-2.5M9.5 19.5L12 17l2.5 2.5",
  },
  "region.piltover": { d: "M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 8l4 2.3v4.4L12 17l-4-2.3v-4.4z" },
  "region.zaun": { d: "M9 3h6M10 3v6l-5 9a2 2 0 002 3h10a2 2 0 002-3l-5-9V3M8 15h8" },
  "region.bilgewater": {
    d: "M12 5v16M7 12h10M5 15a7 6 0 0014 0M12 3a1.5 1.5 0 100 3 1.5 1.5 0 000-3z",
  },
  "region.shadow-isles": {
    d: "M6 21V11a6 6 0 0112 0v10l-3-2-3 2-3-2z",
    dots: [
      [10, 11],
      [14, 11],
    ],
  },
  "region.void": { d: EYE },
  "region.shurima": {
    d: "M12 8a4 4 0 100 8 4 4 0 000-8zM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9L7 7M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1",
  },
  "region.targon": { d: "M3 20l6-10 4 6 2-3 6 7zM17 3v4M15 5h4" },
  "region.bandle-city": { d: "M4 12a8 7 0 0116 0zM10 12v7h4v-7" },
  "region.ixtal": { d: "M12 21v-7M12 14c-4 0-6-3-6-6 4 0 6 2 6 6zM12 14c4 0 6-3 6-6-4 0-6 2-6 6z" },
  "region.runeterra": { d: GLOBE },
  "lore.yordle": {
    d: "M7 4l2 5M17 4l-2 5M5 14a7 6 0 0014 0 7 6 0 00-14 0z",
    dots: [
      [10, 14],
      [14, 14],
    ],
  },
  "lore.darkin": { d: "M6 4c2 6 3 11 3 16M11 3c2 6 3 12 3 17M16 4c2 6 3 10 3 15" },
  // A feather (Ionia is the leaf).
  "lore.vastayan": {
    d: "M19 4C11 5 7 10 7 17l-3 3M7 17c6-1 11-5 12-13M10 14l3-1M9 11l3-.5M12 8l2 .5",
  },
  "lore.undead": {
    d: "M12 3a7 7 0 00-4 12.7V19h8v-3.3A7 7 0 0012 3zM10 19v2M14 19v2",
    dots: [
      [9.5, 11],
      [14.5, 11],
    ],
  },
  "lore.golem": { d: "M5 8l7-4 7 4v8l-7 4-7-4zM5 8l7 4 7-4M12 12v8" },
  "lore.spirit-god": { d: "M12 9a3 3 0 100 6 3 3 0 000-6zM12 3a9 9 0 100 18 9 9 0 000-18z" },
  // A running figure with speed lines behind it.
  "kit.dash-leap": {
    d: "M1.5 8.5h3M1 12h2.5M1.5 15.5h1.5",
    solid: "M17.2 2.1a2.2 2.2 0 100 4.4 2.2 2.2 0 000-4.4z",
    bold: "M15 8.6c-.9 1.7-2 3.3-3.2 4.8M15 8.6c1.4.4 2.5 1.4 3.2 2.6l2.6-1.2M14.8 8.4c-1.3-.7-2.6-1-3.8-.8L9.6 9.6M11.8 13.4c1.6.6 2.9 1.6 3.4 3l-.5 4M11.8 13.4c-.7 1.6-1.6 2.8-2.8 3.6l-2.4.4",
  },
  "kit.blink": { d: "M4 12h2M9 12h2M14 12h6M17 9l3 3-3 3" },
  "kit.global-ult": { d: GLOBE },
  "kit.stealth": { d: EYE + "M3 3l18 18" },
  "kit.untargetable": { d: "M12 3a9 9 0 100 18 9 9 0 000-18z", dashed: true },
  "kit.shield": { d: SHIELD },
  "kit.heal": { d: "M9.5 4h5v5.5H20v5h-5.5V20h-5v-5.5H4v-5h5.5z" },
  // A heart inside a coming-back-around arrow.
  "kit.revive": {
    d: "M20 12a8 8 0 11-3-6.2M20 4v5h-5M12 16.5s-4-2.4-4-5a2 2 0 014-.6 2 2 0 014 .6c0 2.6-4 5-4 5z",
  },
  skin: { d: SPARK },
  "pro.worlds-final": { d: TROPHY },
  // An open book for the lore family as a whole, in the settings (no category uses it).
  "family.lore": {
    d: "M12 6C10 4.5 7 4 4 4v14c3 0 6 .5 8 2 2-1.5 5-2 8-2V4c-3 0-6 .5-8 2zM12 6v14",
  },
  "pro.player": { d: "M12 4a4 4 0 100 8 4 4 0 000-8zM4 21c0-4 4-6 8-6s8 2 8 6" },
};

export const FALLBACK: Glyph = { d: "M12 3l8 4.5v9L12 21l-8-4.5v-9z" };

/** The glyph for a category label key such as "category.class.mage". */
export function glyphFor(labelKey: string): Glyph {
  const parts = labelKey.replace(/^category\./, "").split(".");
  return GLYPHS[parts.slice(0, 2).join(".")] ?? GLYPHS[parts[0] ?? ""] ?? FALLBACK;
}

const CDRAGON = "https://raw.communitydragon.org/latest/plugins";
const CLASSES = new Set(["assassin", "fighter", "mage", "marksman", "support", "tank"]);
const POSITION_FILES: Record<string, string> = {
  top: "top",
  jungle: "jungle",
  mid: "middle",
  bot: "bottom",
  support: "utility",
};

/** The region crests on Riot's Universe site, one per region. */
const UNIVERSE = "https://universe.leagueoflegends.com/images";
const REGION_CRESTS: Record<string, string> = {
  "bandle-city": "bandle_city",
  bilgewater: "bilgewater",
  demacia: "demacia",
  freljord: "freljord",
  ionia: "iona",
  ixtal: "ixtal",
  noxus: "noxus",
  piltover: "piltover",
  "shadow-isles": "shadow_isles",
  shurima: "shurima",
  targon: "mt_targon",
  void: "void",
  zaun: "zaun",
};
/** Runeterra itself has no crest there; Legends of Runeterra's icon for it is in color. */
const RUNETERRA_ICON = "https://dd.b.pvp.net/latest/core/en_us/img/regions/icon-runeterra.png";

const GAME_DATA =
  "https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default";
const GAME_DATA_ICONS: Record<string, string> = {
  "pro.worlds-final": "assets/missions/worlds2023_tracker.svg",
};
/**
 * Gold icons from the League of Legends Wiki: the range types, the lore races (as Teamfight Tactics
 * traits) and one per skin line. Skin lines have no icons in the game files, so they use the
 * line's logo where the wiki has one, otherwise the Teamfight Tactics trait of the same theme
 * (Inferno is Infernal, Beach Pop is Pool Party).
 */
const WIKI = "https://wiki.leagueoflegends.com/en-us/images";
const WIKI_ICONS: Record<string, string> = {
  "range.melee": "Melee_role.png",
  "range.ranged": "Ranged_role.png",
  "lore.yordle": "Yordle_TFT_icon_old.svg",
  "lore.darkin": "Darkin_TFT_icon.svg",
  // Teamfight Tactics' Wild trait (a paw) was its vastayan and beast trait.
  "lore.vastayan": "Wild_TFT_icon.svg",
  "lore.undead": "Abomination_TFT_icon.svg",
  "lore.golem": "Brawler_TFT_icon.svg",
  "lore.spirit-god": "God-King_TFT_icon.svg",
  "skin.worlds-winner": "Worlds_Crest_icon.svg",
  "skin.high-noon": "High_Noon_Logo.svg",
  "skin.spirit-blossom": "Spirit_Blossom_Beyond_Crest_icon.svg",
  "skin.project": "PROJECT_Logo.svg",
  "skin.pool-party": "Beach_Pop_TFT_icon.svg",
  "skin.infernal": "Inferno_TFT_icon_old.svg",
  "skin.coven": "Coven_TFT_icon.svg",
  "skin.nightbringer-and-dawnbringer": "Nightbringer_TFT_icon.svg",
  "skin.victorious": "Victorious_TFT_icon.svg",
};
/** Wiki icons whose art sits small inside its canvas, so they are shown larger to match the rest. */
const SMALL_ART = new Set(["lore.undead"]);
const keyOf = (labelKey: string) =>
  labelKey
    .replace(/^category\./, "")
    .split(".")
    .slice(0, 2)
    .join(".");

/** Gold icons drawn for this game, in the same style, where Riot has none. */
const BUNDLED_ICONS: Record<string, string> = {
  // A sprinter with fading afterimages, and for blink the runner traced from the Flash spell's
  // icon, with its afterimage.
  "kit.dash-leap": dashIcon,
  "kit.blink": blinkIcon,
  // Filled versions of the other kit marks: a plain globe, the crossed-out eye of stealth, a sword
  // that can't be targeted, a shield, a cross, and two wings around a halo for coming back.
  "kit.global-ult": globeIcon,
  "kit.stealth": stealthIcon,
  "kit.untargetable": untargetableIcon,
  "kit.shield": shieldIcon,
  "kit.heal": healIcon,
  "kit.revive": reviveIcon,
  // The pointed gem of Prestige Edition skins.
  "skin.prestige": prestigeIcon,
  // The crescent and orb on Blood Moon wards and borders.
  "skin.blood-moon": bloodMoonIcon,
  "skin.day-job": dayJobIcon,
};

/** How an official icon is tinted for the light theme, by "group.id". */
type Tone = "colored" | "gold";
const toneOf = (labelKey: string): Tone => {
  const [group = "", id = ""] = labelKey.replace(/^category\./, "").split(".");
  // Legends of Runeterra's full-color icon is not tinted.
  if (group === "region" && id === "runeterra") return "colored";
  return "gold";
};

/** Riot's own icon for a category, or a gold one drawn to match, where there is one. */
export function officialIconUrl(labelKey: string): string | null {
  const [group, id = ""] = labelKey.replace(/^category\./, "").split(".");
  const key = `${group}.${id}`;
  const gameData = GAME_DATA_ICONS[key];
  if (gameData) return `${GAME_DATA}/${gameData}`;
  const wiki = WIKI_ICONS[key];
  if (wiki) return `${WIKI}/${wiki}`;
  const bundled = BUNDLED_ICONS[key];
  if (bundled) return bundled;
  if (group === "class" && CLASSES.has(id)) {
    return `${CDRAGON}/rcp-fe-lol-champion-details/global/default/role-icon-${id}.png`;
  }
  if (group === "region" && id === "runeterra") return RUNETERRA_ICON;
  const crest = REGION_CRESTS[id];
  if (group === "region" && crest) return `${UNIVERSE}/${crest}_crest_icon.png`;
  const file = POSITION_FILES[id];
  if (group === "position" && file) {
    return `${CDRAGON}/rcp-fe-lol-static-assets/global/default/svg/position-${file}.svg`;
  }
  return null;
}

/** A pro player's photo for "category.pro.player.<slug>", when Leaguepedia has one. */
export function playerFaceUrl(labelKey: string): string | null {
  const [group, kind, slug = ""] = labelKey.replace(/^category\./, "").split(".");
  return group === "pro" && kind === "player" ? proFaceUrl(slug) : null;
}

/**
 * One icon per category: a pro player's photo, Riot's own icon where it has one, otherwise an
 * outline drawn in the current text color. A failed image load falls back to the drawn one.
 */
export function CategoryIcon({ labelKey }: { labelKey: string }) {
  const [failed, setFailed] = useState(false);
  const face = failed ? null : playerFaceUrl(labelKey);
  if (face) {
    return (
      <img
        className="category-icon face"
        src={face}
        alt=""
        width={96}
        height={96}
        onError={() => setFailed(true)}
      />
    );
  }
  const official = failed ? null : officialIconUrl(labelKey);
  if (official) {
    return (
      <img
        className={`category-icon official ${toneOf(labelKey)}${SMALL_ART.has(keyOf(labelKey)) ? " small-art" : ""}`}
        src={official}
        alt=""
        width={24}
        height={24}
        onError={() => setFailed(true)}
      />
    );
  }
  const glyph = glyphFor(labelKey);
  return (
    <svg className="category-icon" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path
        d={glyph.d}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={glyph.dashed ? "3 3" : undefined}
      />
      {glyph.solid && <path d={glyph.solid} fill="currentColor" />}
      {glyph.bold && (
        <path
          d={glyph.bold}
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {glyph.dots?.map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="1.6" fill="currentColor" />
      ))}
    </svg>
  );
}
