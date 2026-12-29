import { DEFAULT_BLOCKLIST } from "./blocklist.js";

/** Invisible characters people use to split a word or hide a link. */
const INVISIBLE = /[\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff]/gu;
// eslint-disable-next-line no-control-regex -- stripping control characters is the point
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/gu;

/** Cleans a message: no control or invisible characters, one space between words. */
export function sanitize(text: string): string {
  return text
    .normalize("NFC")
    .replace(CONTROL, " ")
    .replace(INVISIBLE, "")
    .replace(/\s+/gu, " ")
    .trim();
}

const SCHEME = String.raw`[a-z][a-z0-9+.-]*:\/\/`;
const TLDS = [
  "com",
  "net",
  "org",
  "io",
  "gg",
  "tv",
  "me",
  "co",
  "ly",
  "app",
  "dev",
  "xyz",
  "info",
  "biz",
  "gl",
  "to",
  "cc",
  "ws",
  "link",
  "click",
  "top",
  "site",
  "online",
  "store",
  "live",
  "fun",
  "be",
  "ru",
  "cn",
  "jp",
  "kr",
  "br",
  "de",
  "fr",
  "es",
  "pt",
  "tr",
  "uk",
  "us",
].join("|");
const LINK = new RegExp(
  `(?:${SCHEME}|\\bwww\\.|\\b[a-z0-9-]{2,}(?:\\.[a-z0-9-]+)*\\.(?:${TLDS})(?![a-z0-9]))`,
  "iu",
);

/**
 * Whether a message has a web address in it: one with a scheme (https://),
 * starting with "www.", or ending in a common domain ("example.com"). Full
 * width dots and letters count as ordinary ones. It can't catch an address
 * spelled out in words.
 */
export function containsLink(text: string): boolean {
  const plain = sanitize(text).normalize("NFKC").replace(/[。｡]/gu, ".");
  return LINK.test(plain);
}

/** Digits and symbols people swap for letters. */
const LOOKALIKES: Readonly<Record<string, string>> = {
  "0": "o",
  "1": "i",
  "3": "e",
  "4": "a",
  "5": "s",
  "7": "t",
  "@": "a",
  $: "s",
  "!": "i",
  "|": "i",
  "€": "e",
};

/**
 * Lower case, no accents, look-alikes swapped, and exactly as long as the
 * input, so a match in the result points at the same place in the original.
 * A look-alike only counts as a letter between letters or other look-alikes:
 * the "!" in "gg!" and the "3" in "3 turns" are not letters.
 */
function fold(text: string): string {
  const chars = [...text];
  const inWord = (char: string | undefined) =>
    char !== undefined && (/\p{L}/u.test(char) || char in LOOKALIKES);
  let out = "";
  chars.forEach((char, index) => {
    let folded = char;
    if (/\p{Script=Latin}/u.test(char)) {
      folded = char.normalize("NFD")[0] ?? char;
      const lower = folded.toLowerCase();
      if (lower.length === folded.length) folded = lower;
    } else if (char in LOOKALIKES && inWord(chars[index - 1]) && inWord(chars[index + 1])) {
      folded = LOOKALIKES[char] ?? char;
    }
    out += folded.length === char.length ? folded : "?".repeat(char.length);
  });
  return out;
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);

/**
 * The pattern for one word. A Latin word allows repeated letters and a
 * separator between letters ("f.a.g.g.o.t"), and must stand alone. Any other
 * script is matched as written.
 */
function patternFor(word: string): RegExp {
  const letters = fold(word);
  if (!/^[a-z]+$/u.test(letters)) return new RegExp(escapeRegExp(word), "gu");
  // A short word gets a narrower separator, so it doesn't match across ordinary words.
  const separator = letters.length >= 5 ? String.raw`[\s.\-_*]{0,2}` : String.raw`[.\-_*]?`;
  const body = [...letters].map((letter) => `${letter}+`).join(separator);
  return new RegExp(`(?<![a-z])${body}s?(?![a-z])`, "gu");
}

const patterns = new Map<string, RegExp>();
const patternOf = (word: string): RegExp => {
  let pattern = patterns.get(word);
  if (!pattern) patterns.set(word, (pattern = patternFor(word)));
  pattern.lastIndex = 0;
  return pattern;
};

/** Replaces every blocked word with asterisks of the same length. */
export function maskSlurs(
  text: string,
  words: readonly string[] = DEFAULT_BLOCKLIST,
): { text: string; masked: boolean } {
  const folded = fold(text);
  const chars = [...text];
  // Positions are UTF-16 units, as in the folded text; `chars` is by code point.
  const mask = new Array<boolean>(text.length).fill(false);
  for (const word of words) {
    for (const match of folded.matchAll(patternOf(word))) {
      for (let i = match.index; i < match.index + match[0].length; i++) mask[i] = true;
    }
  }
  if (!mask.some(Boolean)) return { text, masked: false };
  let unit = 0;
  const out = chars.map((char) => {
    const hidden = mask.slice(unit, unit + char.length).some(Boolean) && char.trim() !== "";
    unit += char.length;
    return hidden ? "*" : char;
  });
  return { text: out.join(""), masked: true };
}

export type ModerationResult =
  { ok: true; text: string; masked: boolean } | { ok: false; reason: "links" | "empty" };

/** Cleans a message and applies the chat rules: no links, slurs masked. */
export function moderate(text: string, words?: readonly string[]): ModerationResult {
  const clean = sanitize(text);
  if (!clean) return { ok: false, reason: "empty" };
  if (containsLink(clean)) return { ok: false, reason: "links" };
  const masked = maskSlurs(clean, words);
  return { ok: true, text: masked.text, masked: masked.masked };
}
