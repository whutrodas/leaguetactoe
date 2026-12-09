// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import i18n from "../i18n/index.js";
import { applyTheme, THEME_STORAGE_KEY } from "../lib/theme.js";
import { ThemeToggle } from "./ThemeToggle.js";

afterEach(cleanup);
beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

const renderToggle = () =>
  render(
    <I18nextProvider i18n={i18n}>
      <ThemeToggle />
    </I18nextProvider>,
  );

describe("ThemeToggle", () => {
  it("switches to the light theme and remembers it", () => {
    localStorage.setItem(THEME_STORAGE_KEY, "dark");
    renderToggle();
    fireEvent.click(screen.getByRole("button", { name: "Switch to light theme" }));
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
    expect(screen.getByRole("button", { name: "Switch to dark theme" })).toBeTruthy();
  });

  it("starts from the saved theme", () => {
    localStorage.setItem(THEME_STORAGE_KEY, "light");
    applyTheme("light");
    renderToggle();
    expect(screen.getByRole("button", { name: "Switch to dark theme" })).toBeTruthy();
  });
});
