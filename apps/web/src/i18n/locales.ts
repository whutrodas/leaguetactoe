/**
 * Every language the game is planned in, with its name in that language.
 * The switcher only offers the ones that have translations (see `LANGUAGES`).
 */
export const LANGUAGE_NAMES = {
  en: "English",
  ko: "한국어",
  zh: "中文",
  ja: "日本語",
  fr: "Français",
  es: "Español",
  pt: "Português",
  tr: "Türkçe",
} as const;

export type LanguageCode = keyof typeof LANGUAGE_NAMES;
export const LANGUAGE_STORAGE_KEY = "ltt.language";
