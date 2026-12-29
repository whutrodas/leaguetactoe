// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import en from "../../i18n/en.json";
import faces from "../../lib/proFaces.json";
import { afterEach, describe, expect, it } from "vitest";
import {
  CategoryIcon,
  FALLBACK,
  glyphFor,
  officialIconUrl,
  playerFaceUrl,
} from "./CategoryIcon.js";

afterEach(cleanup);

const labelKeys = (): string[] => {
  const keys: string[] = [];
  const walk = (node: unknown, path: string) => {
    if (typeof node === "string") keys.push(`category.${path}`);
    else for (const [k, v] of Object.entries(node as object)) walk(v, path ? `${path}.${k}` : k);
  };
  walk(en.category, "");
  return keys;
};

describe("CategoryIcon", () => {
  it("uses the game's own icon for classes and positions", () => {
    const { container } = render(<CategoryIcon labelKey="category.class.mage" />);
    expect(container.querySelector("img")?.getAttribute("src")).toMatch(/role-icon-mage\.png$/);
    expect(officialIconUrl("category.position.mid")).toMatch(/position-middle\.svg$/);
    expect(officialIconUrl("category.position.support")).toMatch(/position-utility\.svg$/);
    expect(officialIconUrl("category.region.demacia")).toMatch(/demacia_crest_icon\.png$/);
    expect(officialIconUrl("category.region.ionia")).toMatch(/iona_crest_icon\.png$/);
    expect(officialIconUrl("category.region.void")).toMatch(/void_crest_icon\.png$/);
    expect(officialIconUrl("category.region.ixtal")).toMatch(/ixtal_crest_icon\.png$/);
    expect(officialIconUrl("category.region.zaun")).not.toBe(
      officialIconUrl("category.region.piltover"),
    );
    expect(officialIconUrl("category.region.runeterra")).toMatch(/icon-runeterra\.png$/);
    expect(officialIconUrl("category.nothing.here")).toBeNull();
  });

  it("shows a pro player's photo, and the person icon when there is none", () => {
    const { container, rerender } = render(<CategoryIcon labelKey="category.pro.player.faker" />);
    expect(container.querySelector("img")?.getAttribute("src")).toContain("/revision/latest/");
    expect(playerFaceUrl("category.pro.player.nobody")).toBeNull();
    expect(playerFaceUrl("category.class.mage")).toBeNull();
    rerender(<CategoryIcon labelKey="category.pro.player.nobody" />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("path")).not.toBeNull();
  });

  it("only has photos for players the game knows", () => {
    const players = new Set(labelKeys().filter((key) => key.startsWith("category.pro.player.")));
    const unknown = Object.keys(faces).filter(
      (slug) => !players.has(`category.pro.player.${slug}`),
    );
    expect(unknown).toEqual([]);
  });

  it("darkens gold icons in the light theme but leaves full-color art alone", () => {
    const tone = (labelKey: string) =>
      render(<CategoryIcon labelKey={labelKey} />).container.querySelector("img")?.className;
    expect(tone("category.lore.yordle")).toContain("gold");
    expect(tone("category.class.mage")).toContain("gold");
    expect(tone("category.region.runeterra")).toContain("colored");
  });

  it("enlarges the Undead icon, whose art is small in its canvas", () => {
    const img = (labelKey: string) =>
      render(<CategoryIcon labelKey={labelKey} />).container.querySelector("img")?.className;
    expect(img("category.lore.undead")).toContain("small-art");
    expect(img("category.lore.golem")).not.toContain("small-art");
  });

  it("falls back to a drawn icon when the image does not load", () => {
    const { container } = render(<CategoryIcon labelKey="category.class.mage" />);
    fireEvent.error(container.querySelector("img") as Element);
    expect(container.querySelector("path")?.getAttribute("d")).toBe(
      glyphFor("category.class.mage").d,
    );
  });

  it("uses Riot's own art for the Worlds final, and the wiki's for ranges and lore", () => {
    expect(officialIconUrl("category.pro.worlds-final")).toMatch(
      /^https:\/\/raw\.communitydragon\.org\//,
    );
    const lore = labelKeys().filter((key) => key.startsWith("category.lore."));
    const urls = lore.map((key) => officialIconUrl(key));
    expect(urls.every((url) => url?.startsWith("https://wiki.leagueoflegends.com/"))).toBe(true);
    expect(new Set(urls).size).toBe(lore.length);
    expect(officialIconUrl("category.range.melee")).toMatch(/\/Melee_role\.png$/);
    expect(officialIconUrl("category.range.ranged")).toMatch(/\/Ranged_role\.png$/);
  });

  it("gives every skin line a gold icon of its own", () => {
    const skins = labelKeys().filter((key) => key.startsWith("category.skin."));
    expect(skins.length).toBeGreaterThan(10);
    const urls = skins.map((key) => officialIconUrl(key));
    expect(urls.filter((url) => url === null)).toEqual([]);
    expect(new Set(urls).size).toBe(skins.length);
  });

  it("uses a gold icon of its own for every kit category", () => {
    const kit = labelKeys().filter((key) => key.startsWith("category.kit."));
    expect(kit.length).toBeGreaterThan(2);
    const urls = kit.map((key) => officialIconUrl(key));
    expect(urls.filter((url) => !url)).toEqual([]);
    expect(new Set(urls).size).toBe(kit.length);
  });

  it("draws the dash figure with a solid head and a thick body if its icon does not load", () => {
    const { container } = render(<CategoryIcon labelKey="category.kit.dash-leap" />);
    fireEvent.error(container.querySelector("img") as Element);
    const glyph = glyphFor("category.kit.dash-leap");
    expect(container.querySelector('path[fill="currentColor"]')?.getAttribute("d")).toBe(
      glyph.solid,
    );
    expect(container.querySelector('path[stroke-width="3"]')?.getAttribute("d")).toBe(glyph.bold);
  });

  it("draws a path for a category without an official icon", () => {
    const { container } = render(<CategoryIcon labelKey="category.nothing.here" />);
    expect(container.querySelector("path")?.getAttribute("d")).toBe(
      glyphFor("category.nothing.here").d,
    );
  });

  it("falls back to the group icon, then to a plain one", () => {
    expect(glyphFor("category.skin.high-noon")).toBe(glyphFor("category.skin.prestige"));
    expect(glyphFor("category.pro.player.faker")).toBe(glyphFor("category.pro.player.bin"));
    expect(glyphFor("category.nothing.here").d).toBeTruthy();
  });

  it("has an official icon for every region", () => {
    const regions = labelKeys().filter((key) => key.startsWith("category.region."));
    expect(regions).toHaveLength(14);
    expect(regions.filter((key) => officialIconUrl(key) === null)).toEqual([]);
  });

  it("gives every class, range, position, region, lore and kit an icon of its own", () => {
    const keys = labelKeys().filter((key) =>
      /^category\.(class|range|position|region|lore|kit)\./.test(key),
    );
    expect(keys.length).toBeGreaterThan(30);
    expect(keys.filter((key) => glyphFor(key) === FALLBACK)).toEqual([]);
  });

  it("gives the lore family an icon no category uses", () => {
    const lore = glyphFor("family.lore");
    expect(lore).not.toBe(FALLBACK);
    expect(labelKeys().filter((key) => glyphFor(key).d === lore.d)).toEqual([]);
  });
});
