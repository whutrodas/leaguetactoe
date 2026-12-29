// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import en from "../../i18n/en.json";
import sources from "../../lib/officialIcons.json";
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

/** The committed official icons: file name to the URL (or inlined data) the build gives it. */
const officialFiles = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>("../../assets/official-icons/*", {
      eager: true,
      query: "?url",
      import: "default",
    }),
  ).map(([path, url]) => [path.replace(/^.*\//, ""), url]),
);

describe("CategoryIcon", () => {
  it("uses every local copy for the category it is named after", () => {
    expect(Object.keys(officialFiles).length).toBeGreaterThan(30);
    for (const [file, url] of Object.entries(officialFiles)) {
      expect(officialIconUrl(`category.${file.replace(/\.(png|svg)$/, "")}`)).toBe(url);
    }
  });

  it("bundles an icon of its own for every category drawn for this game", () => {
    const drawn = Object.entries(sources).flatMap(([key, url]) => (url === null ? [key] : []));
    expect(drawn.length).toBeGreaterThan(5);
    const urls = drawn.map((key) => officialIconUrl(`category.${key}`));
    expect(urls.filter((url) => !url)).toEqual([]);
    expect(new Set(urls).size).toBe(drawn.length);
  });

  it("loads no category icon from another site", () => {
    const urls = labelKeys().flatMap((key) => officialIconUrl(key) ?? []);
    expect(urls.length).toBeGreaterThan(50);
    expect(urls.filter((url) => /^(https?:)?\/\//.test(url))).toEqual([]);
  });

  it("uses the game's own icon for classes, positions and regions", () => {
    const { container } = render(<CategoryIcon labelKey="category.class.mage" />);
    expect(container.querySelector("img")?.getAttribute("src")).toBe(
      officialFiles["class.mage.png"],
    );
    expect(officialIconUrl("category.position.mid")).toBe(officialFiles["position.mid.svg"]);
    expect(officialIconUrl("category.region.ionia")).toBe(officialFiles["region.ionia.png"]);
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

  it("uses an official icon for the Worlds final, the ranges and each lore race", () => {
    const url = (key: string) => officialIconUrl(`category.${key}`);
    expect(url("pro.worlds-final")).toBe(officialFiles["pro.worlds-final.svg"]);
    expect(url("range.melee")).toBe(officialFiles["range.melee.png"]);
    expect(url("range.ranged")).toBe(officialFiles["range.ranged.png"]);
    const lore = labelKeys().filter((key) => key.startsWith("category.lore."));
    const urls = lore.map((key) => officialIconUrl(key));
    expect(urls).toEqual(lore.map((key) => officialFiles[`${key.replace("category.", "")}.svg`]));
    expect(new Set(urls).size).toBe(lore.length);
  });

  it("never gives two skin lines the same icon", () => {
    // A line the data refresh just added can still be without one; it shows the drawn spark.
    const skins = labelKeys().filter((key) => key.startsWith("category.skin."));
    const urls = skins.flatMap((key) => officialIconUrl(key) ?? []);
    expect(urls.length).toBeGreaterThan(5);
    expect(new Set(urls).size).toBe(urls.length);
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
