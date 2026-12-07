import { z } from "zod";

/** UI / champion-name locales supported by the game. */
export const LOCALES = ["en", "ko", "zh", "ja", "fr", "es", "pt", "tr"] as const;

export const LocaleSchema = z.enum(LOCALES);
export type Locale = z.infer<typeof LocaleSchema>;

export const DEFAULT_LOCALE: Locale = "en";

/**
 * Data Dragon locale code per game locale. Where Data Dragon offers several
 * variants we picked: Simplified Chinese (zh_CN), Spain Spanish (es_ES) and
 * Brazilian Portuguese (pt_BR).
 */
export const DDRAGON_LOCALE = {
  en: "en_US",
  ko: "ko_KR",
  zh: "zh_CN",
  ja: "ja_JP",
  fr: "fr_FR",
  es: "es_ES",
  pt: "pt_BR",
  tr: "tr_TR",
} as const satisfies Record<Locale, string>;
