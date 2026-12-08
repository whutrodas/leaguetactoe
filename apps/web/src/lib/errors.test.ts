import { afterEach, describe, expect, it } from "vitest";
import i18n from "../i18n/index.js";
import { errorText } from "./errors.js";

describe("errorText", () => {
  afterEach(async () => {
    await i18n.changeLanguage("en");
  });

  it("uses the reason's text in the player's language", async () => {
    await i18n.changeLanguage("fr");
    const text = errorText(i18n.t, {
      code: "illegal-action",
      message: "Wait for another player to join",
      reason: "waiting-for-opponent",
    });
    expect(text).toBe("Attendez qu'un autre joueur rejoigne.");
  });

  it("translates entering a lobby while in another one and changing settings mid-game", async () => {
    await i18n.changeLanguage("es");
    expect(
      errorText(i18n.t, {
        code: "illegal-action",
        message: "Leave your current lobby first",
        reason: "in-another-lobby",
      }),
    ).toBe("Sal primero de tu sala actual.");
    expect(
      errorText(i18n.t, {
        code: "illegal-action",
        message: "Settings can't change once the game has started",
        reason: "settings-locked",
      }),
    ).toBe("Los ajustes no se pueden cambiar una vez empezada la partida.");
  });

  it("uses the code's text for a reason the app doesn't know", () => {
    expect(errorText(i18n.t, { code: "lobby-full", message: "x", reason: "new" })).toBe(
      "That lobby is full.",
    );
  });

  it("shows a server failure with the generic text, not the server's words", async () => {
    await i18n.changeLanguage("ko");
    expect(errorText(i18n.t, { code: "internal-error", message: "Something went wrong" })).toBe(
      i18n.t("errors.generic"),
    );
    expect(i18n.t("errors.generic")).not.toBe("Something went wrong");
  });

  it("falls back to the server's words only for a code the app doesn't know", () => {
    expect(errorText(i18n.t, { code: "something-new", message: "Server says no" })).toBe(
      "Server says no",
    );
    expect(errorText(i18n.t, { code: "something-new" })).toBe(
      "Something went wrong. Please try again.",
    );
  });
});
