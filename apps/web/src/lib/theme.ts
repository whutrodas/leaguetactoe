import { readItem, writeItem } from "./storage.js";

export type Theme = "light" | "dark";

/** Also read by the inline script in index.html: keep the two in step. */
export const THEME_STORAGE_KEY = "ltt.theme";

/** Browser bar color per theme: each theme's --bg-raised in theme.css. */
const THEME_COLORS: Record<Theme, string> = { dark: "#0a1322", light: "#ffffff" };

/** The saved choice, or the system setting until the player picks one. */
export function currentTheme(): Theme {
  const saved = readItem(THEME_STORAGE_KEY);
  if (saved === "light" || saved === "dark") return saved;
  return typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: light)").matches
    ? "light"
    : "dark";
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_COLORS[theme]);
}

export function saveTheme(theme: Theme): void {
  writeItem(THEME_STORAGE_KEY, theme);
  applyTheme(theme);
}
