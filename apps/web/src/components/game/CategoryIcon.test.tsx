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
  it("uses the game's own icon for positions and regions", () => {
    const { container } = render(<CategoryIcon labelKey="category.position.mid" />);
    expect(container.querySelector("img")?.getAttribute("src")).toMatch(/position-middle\.svg$/);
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
    expect(officialIconUrl("category.lore.golem")).toBeNull();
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

  it("darkens gold icons in the light theme, but not full-color ones", () => {
    const tone = (labelKey: string) =>
      render(<CategoryIcon labelKey={labelKey} />).container.querySelector("img")?.className;
    expect(tone("category.region.demacia")).toContain("gold");
    expect(tone("category.region.runeterra")).toContain("colored");
  });

  it("falls back to a drawn icon when the image does not load", () => {
    const { container } = render(<CategoryIcon labelKey="category.region.demacia" />);
    fireEvent.error(container.querySelector("img") as Element);
    expect(container.querySelector("path")?.getAttribute("d")).toBe(
      glyphFor("category.region.demacia").d,
    );
  });

  it("uses Riot's own art for skin lines and the Worlds final", () => {
    for (const key of ["category.skin.high-noon", "category.pro.worlds-final"]) {
      expect(officialIconUrl(key)).toMatch(/^https:\/\/raw\.communitydragon\.org\//);
    }
  });

  it("draws classes, ranges and lore, whose game art is too small to stay sharp", () => {
    const drawn = labelKeys().filter((key) => /^category\.(class|range|lore)\./.test(key));
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn.filter((key) => officialIconUrl(key) !== null)).toEqual([]);
  });

  it("draws every kit icon instead of using game art", () => {
    const kit = labelKeys().filter((key) => key.startsWith("category.kit."));
    expect(kit.length).toBeGreaterThan(0);
    expect(kit.filter((key) => officialIconUrl(key) !== null)).toEqual([]);
  });

  it("draws the dash figure with a solid head and a thick body", () => {
    const { container } = render(<CategoryIcon labelKey="category.kit.dash-leap" />);
    const glyph = glyphFor("category.kit.dash-leap");
    expect(container.querySelector('path[fill="currentColor"]')?.getAttribute("d")).toBe(
      glyph.solid,
    );
    expect(container.querySelector('path[stroke-width="3"]')?.getAttribute("d")).toBe(glyph.bold);
  });

  it("draws a path for a category without an official icon", () => {
    const { container } = render(<CategoryIcon labelKey="category.lore.golem" />);
    expect(container.querySelector("path")?.getAttribute("d")).toBe(
      glyphFor("category.lore.golem").d,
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
