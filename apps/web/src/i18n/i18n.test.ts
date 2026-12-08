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

  it("offers all eight languages in the switcher", () => {
    expect(LANGUAGES.map((l) => l.code)).toEqual(["en", "ko", "zh", "ja", "fr", "es", "pt", "tr"]);
    expect(LANGUAGES.find((l) => l.code === "ko")?.name).toBe("한국어");
  });

  it("shows the texts of the chosen language", async () => {
    await i18n.changeLanguage("fr");
    expect(i18n.t("home.create")).toBe("Créer un salon");
    expect(i18n.t("category.class.marksman")).toBe("Tireur");
    expect(document.documentElement.lang).toBe("fr");
    await i18n.changeLanguage("pt-BR");
    expect(i18n.t("home.create")).toBe("Criar sala");
  });

  it("uses English for a language the game doesn't offer", async () => {
    await i18n.changeLanguage("de");
    expect(i18n.resolvedLanguage).toBe("en");
    expect(i18n.t("home.create")).toBe("Create lobby");
    expect(document.documentElement.lang).toBe("en");
  });

  it("has a text for every reason the server refuses a game action", () => {
    const missing = GAME_ERROR_REASONS.filter((reason) => !i18n.exists(`errors.game.${reason}`));
    expect(missing).toEqual([]);
  });

  it("doesn't store the English fallback as the player's choice", async () => {
    await i18n.changeLanguage("de");
    expect(localStorage.getItem("ltt.language")).toBeNull();
  });
});
