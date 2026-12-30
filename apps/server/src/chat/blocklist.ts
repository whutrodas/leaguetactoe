/**
 * Slurs the chat masks, by language. This is a starting point, not a complete
 * list: it only holds words that are slurs wherever they are used, not general
 * profanity, and it is meant to grow. Add a word to the right list.
 *
 * Latin-script words are written in lower case without accents. They match
 * whole words only (so "class" never matches), allow repeated letters and
 * look-alike digits and symbols ("n1gg3r"), and also match with a trailing "s".
 * Words in other scripts match anywhere in a message, because those languages
 * have no spaces between words.
 */
export const BLOCKLIST: Readonly<Record<string, readonly string[]>> = {
  en: [
    "nigger",
    "nigga",
    "faggot",
    "fag",
    "kike",
    "chink",
    "spic",
    "tranny",
    "wetback",
    "gook",
    "retard",
  ],
  es: ["maricon", "sudaca"],
  pt: ["viado", "boiola", "crioulo"],
  fr: ["negre", "bougnoule", "youpin"],
  tr: ["ibne", "gavat"],
  ja: ["ガイジ"],
  ko: ["짱깨", "쪽바리"],
  zh: ["黑鬼", "小日本"],
};

/** Every word of every language. */
export const DEFAULT_BLOCKLIST: readonly string[] = Object.values(BLOCKLIST).flat();
