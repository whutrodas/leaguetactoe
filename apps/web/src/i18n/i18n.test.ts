// @vitest-environment jsdom
import { GAME_ERROR_REASONS } from "@leaguetactoe/shared";
import { beforeEach, describe, expect, it } from "vitest";
import i18n, { LANGUAGES } from "./index.js";
import { LANGUAGE_NAMES } from "./locales.js";

beforeEach(() => localStorage.clear());

describe("i18n", () => {
  it("names the eight planned languages", () => {
    expect(Object.keys(LANGUAGE_NAMES)).toEqual(["en", "ko", "zh", "ja", "fr", "es", "pt", "tr"]);
  });

  it("offers only the languages that have translations", () => {
    expect(LANGUAGES).toEqual([{ code: "en", name: "English" }]);
  });

  it("uses English for a language without translations", async () => {
    await i18n.changeLanguage("ko");
    expect(i18n.resolvedLanguage).toBe("en");
    expect(i18n.t("home.create")).toBe("Create lobby");
    expect(document.documentElement.lang).toBe("en");
  });

  it("has a text for every reason the server refuses a game action", () => {
    const missing = GAME_ERROR_REASONS.filter((reason) => !i18n.exists(`errors.game.${reason}`));
    expect(missing).toEqual([]);
  });

  it("doesn't store the English fallback as the player's choice", async () => {
    await i18n.changeLanguage("ko");
    expect(localStorage.getItem("ltt.language")).toBeNull();
  });
});
