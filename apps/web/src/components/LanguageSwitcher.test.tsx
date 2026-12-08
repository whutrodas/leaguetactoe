// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import i18n from "../i18n/index.js";
import { LanguageSwitcher } from "./LanguageSwitcher.js";

afterEach(cleanup);
beforeEach(() => localStorage.clear());

const renderSwitcher = (languages?: Parameters<typeof LanguageSwitcher>[0]["languages"]) =>
  render(
    <I18nextProvider i18n={i18n}>
      <LanguageSwitcher languages={languages} />
    </I18nextProvider>,
  );

describe("LanguageSwitcher", () => {
  it("is hidden when only one language is offered", () => {
    renderSwitcher([{ code: "en", name: "English" }]);
    expect(screen.queryByLabelText("Language")).toBeNull();
  });

  it("offers all eight languages by default", () => {
    renderSwitcher();
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "English",
      "한국어",
      "中文",
      "日本語",
      "Français",
      "Español",
      "Português",
      "Türkçe",
    ]);
  });

  it("lists the languages it is given", () => {
    renderSwitcher([
      { code: "en", name: "English" },
      { code: "ko", name: "한국어" },
    ]);
    const options = screen.getAllByRole("option").map((o) => o.textContent);
    expect(options).toEqual(["English", "한국어"]);
  });

  it("remembers the language the player picks", () => {
    renderSwitcher([
      { code: "en", name: "English" },
      { code: "ko", name: "한국어" },
    ]);
    fireEvent.change(screen.getByLabelText("Language"), { target: { value: "ko" } });
    expect(localStorage.getItem("ltt.language")).toBe("ko");
  });
});
