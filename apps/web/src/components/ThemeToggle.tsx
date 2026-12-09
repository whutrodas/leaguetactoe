import { useState } from "react";
import { useTranslation } from "react-i18next";
import { currentTheme, saveTheme, type Theme } from "../lib/theme.js";

const SUN =
  "M12 8a4 4 0 100 8 4 4 0 000-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4";
const MOON = "M20 14.5A8 8 0 019.5 4 8 8 0 1020 14.5z";

/** Switches between the light and dark theme and remembers the choice. */
export function ThemeToggle() {
  const { t } = useTranslation();
  const [theme, setTheme] = useState<Theme>(currentTheme);
  const next: Theme = theme === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      className="theme-toggle"
      aria-label={t(next === "light" ? "nav.themeToLight" : "nav.themeToDark")}
      onClick={() => {
        saveTheme(next);
        setTheme(next);
      }}
    >
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <path
          d={theme === "dark" ? SUN : MOON}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}
