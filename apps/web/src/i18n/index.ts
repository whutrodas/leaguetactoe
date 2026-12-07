import i18n from "i18next";
import LanguageDetector from "i18next-browser-languagedetector";
import { initReactI18next } from "react-i18next";
import en from "./en.json";
import { LANGUAGE_NAMES, LANGUAGE_STORAGE_KEY, type LanguageCode } from "./locales.js";

/** Translations by language. Add a language here once all its texts are in. */
const resources: Partial<Record<LanguageCode, { translation: typeof en }>> = {
  en: { translation: en },
};

/** The languages the switcher offers: the ones that have translations. */
export const LANGUAGES = (Object.keys(resources) as LanguageCode[]).map((code) => ({
  code,
  name: LANGUAGE_NAMES[code],
}));

/**
 * A browser language without translations, or one the game doesn't offer,
 * gets English. A missing text in a translated language falls back to English too.
 */
await i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources,
    fallbackLng: "en",
    supportedLngs: LANGUAGES.map((l) => l.code),
    // "pt-BR" and "zh-TW" use the "pt" and "zh" texts.
    nonExplicitSupportedLngs: true,
    load: "languageOnly",
    interpolation: { escapeValue: false },
    detection: {
      order: ["localStorage", "navigator"],
      lookupLocalStorage: LANGUAGE_STORAGE_KEY,
      // Only a choice made in the switcher is stored (see LanguageSwitcher).
      // Caching here would also store the English fallback a Korean browser
      // gets today, and keep it on English once Korean texts are added.
      caches: [],
    },
  });

/** The page language follows the texts shown, so screen readers pronounce them right. */
const syncDocumentLanguage = () => {
  document.documentElement.lang = i18n.resolvedLanguage ?? "en";
};
syncDocumentLanguage();
i18n.on("languageChanged", syncDocumentLanguage);

export default i18n;
