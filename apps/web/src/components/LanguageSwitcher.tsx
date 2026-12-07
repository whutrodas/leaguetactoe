import { useTranslation } from "react-i18next";
import { LANGUAGES } from "../i18n/index.js";
import { LANGUAGE_STORAGE_KEY } from "../i18n/locales.js";
import { writeItem } from "../lib/storage.js";

/** Hidden while only one language has translations. */
export function LanguageSwitcher({ languages = LANGUAGES }: { languages?: typeof LANGUAGES }) {
  const { i18n, t } = useTranslation();
  if (languages.length < 2) return null;
  return (
    <label className="language">
      <span className="visually-hidden">{t("nav.language")}</span>
      <select
        value={i18n.resolvedLanguage ?? "en"}
        onChange={(event) => {
          writeItem(LANGUAGE_STORAGE_KEY, event.target.value);
          void i18n.changeLanguage(event.target.value);
        }}
      >
        {languages.map((language) => (
          <option key={language.code} value={language.code}>
            {language.name}
          </option>
        ))}
      </select>
    </label>
  );
}
