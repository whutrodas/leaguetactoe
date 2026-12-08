// @vitest-environment node
import { readFileSync } from "node:fs";
import { ERROR_CODES, GAME_ERROR_REASONS } from "@leaguetactoe/shared";
import { describe, expect, it } from "vitest";
import { LANGUAGE_NAMES } from "./locales.js";

/**
 * The missing-key check: every language must have exactly the keys of English,
 * with the same {{placeholders}} in each text and nothing left empty. A new
 * English text fails here until it is translated in every language.
 */
const load = (code: string): unknown =>
  JSON.parse(readFileSync(new URL(`./${code}.json`, import.meta.url), "utf8"));

function flatten(node: unknown, path = ""): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    const full = path ? `${path}.${key}` : key;
    if (typeof value === "string") out.set(full, value);
    else for (const [k, v] of flatten(value, full)) out.set(k, v);
  }
  return out;
}

const slots = (text: string) => (text.match(/\{\{\w+\}\}/g) ?? []).sort().join(",");
const english = flatten(load("en"));
const others = Object.keys(LANGUAGE_NAMES).filter((code) => code !== "en");

describe.each(others)("%s translations", (code) => {
  const texts = flatten(load(code));

  it("has every key of English and no others", () => {
    expect([...english.keys()].filter((key) => !texts.has(key))).toEqual([]);
    expect([...texts.keys()].filter((key) => !english.has(key))).toEqual([]);
  });

  it("keeps the placeholders of each text", () => {
    const changed = [...english].filter(
      ([key, text]) => slots(texts.get(key) ?? "") !== slots(text),
    );
    expect(changed.map(([key]) => key)).toEqual([]);
  });

  it("has no empty texts", () => {
    expect([...texts].filter(([, text]) => !text.trim()).map(([key]) => key)).toEqual([]);
  });

  it("translates the texts people read most, not just copies English", () => {
    for (const key of ["home.create", "lobby.start", "game.yourTurn", "footer.disclaimer"]) {
      expect(texts.get(key), key).not.toBe(english.get(key));
    }
  });
});

describe("english", () => {
  it("has a label for every category family and series format", () => {
    for (const key of ["attributes", "lore", "cosmetics", "pro-play", "kit"]) {
      expect(english.has(`settings.familyNames.${key}`)).toBe(true);
    }
    for (const key of ["bo1", "bo3", "bo5", "endless"]) {
      expect(english.has(`settings.formats.${key}`)).toBe(true);
    }
  });

  it("has a text for every reason and error code the server sends", () => {
    const missing = [
      ...GAME_ERROR_REASONS.map((reason) => `errors.game.${reason}`),
      // A server failure uses the generic text.
      ...ERROR_CODES.filter((code) => code !== "internal-error").map((code) => `errors.${code}`),
    ].filter((key) => !english.has(key));
    expect(missing).toEqual([]);
  });
});
