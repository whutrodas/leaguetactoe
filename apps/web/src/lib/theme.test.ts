// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyTheme, currentTheme, THEME_STORAGE_KEY } from "./theme.js";

const systemPrefersLight = (light: boolean) =>
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: light && query.includes("light") }));

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe("currentTheme", () => {
  it("follows the system setting until a choice is saved", () => {
    systemPrefersLight(true);
    expect(currentTheme()).toBe("light");
    systemPrefersLight(false);
    expect(currentTheme()).toBe("dark");
  });

  it("prefers the saved choice over the system setting", () => {
    systemPrefersLight(true);
    localStorage.setItem(THEME_STORAGE_KEY, "dark");
    expect(currentTheme()).toBe("dark");
  });
});

describe("applyTheme", () => {
  it("sets the theme and the browser bar color", () => {
    document.head.innerHTML = '<meta name="theme-color" content="#0a1322" />';
    applyTheme("light");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe(
      "#ffffff",
    );
  });
});
