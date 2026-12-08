// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../i18n/index.js";
import { ChampionPicker } from "./ChampionPicker.js";

afterEach(cleanup);

const champions = [
  { id: "Kaisa", name: { en: "Kai'Sa" }, icon: "Kaisa.png" },
  { id: "Kayle", name: { en: "Kayle" }, icon: "Kayle.png" },
  { id: "Karma", name: { en: "Karma" }, icon: "Karma.png" },
];

function setup(used: string[] = []) {
  const onPick = vi.fn();
  const onCancel = vi.fn();
  render(
    <ChampionPicker
      champions={champions}
      version="1.0"
      used={new Set(used)}
      label="Claim a cell"
      busy={false}
      onPick={onPick}
      onCancel={onCancel}
    />,
  );
  return { input: screen.getByRole("combobox"), onPick, onCancel };
}

describe("ChampionPicker", () => {
  it("is focused and filters as you type, ignoring case and punctuation", () => {
    const { input } = setup();
    expect(document.activeElement).toBe(input);
    fireEvent.change(input, { target: { value: "KAI sa" } });
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Kai'Sa"]);
  });

  it("moves with the arrow keys and picks with Enter", () => {
    const { input, onPick } = setup();
    fireEvent.change(input, { target: { value: "ka" } });
    expect(screen.getAllByRole("option")).toHaveLength(3);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(input.getAttribute("aria-activedescendant")).toBe(screen.getAllByRole("option")[1]?.id);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onPick).toHaveBeenCalledWith("Kayle");
  });

  it("picks with a tap or click", () => {
    const { input, onPick } = setup();
    fireEvent.change(input, { target: { value: "karm" } });
    fireEvent.mouseDown(screen.getByRole("option"));
    expect(onPick).toHaveBeenCalledWith("Karma");
  });

  it("marks used champions and won't pick them", () => {
    const { input, onPick } = setup(["Kayle"]);
    fireEvent.change(input, { target: { value: "kayle" } });
    expect(screen.getByRole("option").getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByText("used")).toBeTruthy();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onPick).not.toHaveBeenCalled();
  });

  it("clears the text with Escape, then cancels", () => {
    const { input, onCancel } = setup();
    fireEvent.change(input, { target: { value: "ka" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect((input as HTMLInputElement).value).toBe("");
    expect(onCancel).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(onCancel).toHaveBeenCalled();
  });

  it("says when nothing matches", () => {
    const { input } = setup();
    fireEvent.change(input, { target: { value: "zzz" } });
    expect(screen.getByText("No champion found")).toBeTruthy();
  });
});
