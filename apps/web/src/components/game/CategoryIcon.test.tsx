// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import en from "../../i18n/en.json";
import { afterEach, describe, expect, it } from "vitest";
import { CategoryIcon, FALLBACK, glyphFor } from "./CategoryIcon.js";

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
  it("draws a path for a class", () => {
    const { container } = render(<CategoryIcon labelKey="category.class.mage" />);
    expect(container.querySelector("path")?.getAttribute("d")).toBe(
      glyphFor("category.class.mage").d,
    );
  });

  it("falls back to the group icon, then to a plain one", () => {
    expect(glyphFor("category.skin.high-noon")).toBe(glyphFor("category.skin.prestige"));
    expect(glyphFor("category.pro.player.faker")).toBe(glyphFor("category.pro.player.bin"));
    expect(glyphFor("category.nothing.here").d).toBeTruthy();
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
