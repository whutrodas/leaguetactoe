// @vitest-environment jsdom
import { DEFAULT_LOBBY_SETTINGS, type LobbySettings } from "@leaguetactoe/shared";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../i18n/index.js";
import { SettingsForm } from "./SettingsForm.js";

afterEach(cleanup);

const twoFamilies: LobbySettings = { ...DEFAULT_LOBBY_SETTINGS, families: ["lore", "kit"] };

describe("SettingsForm", () => {
  it("shows the defaults: 30 s, steals off, Bo1, every family", () => {
    render(<SettingsForm settings={DEFAULT_LOBBY_SETTINGS} editable onChange={() => {}} />);
    expect((screen.getByLabelText("Time per turn") as HTMLSelectElement).value).toBe("30");
    expect((screen.getByLabelText("Series format") as HTMLSelectElement).value).toBe("bo1");
    expect((screen.getByLabelText(/Steals/) as HTMLInputElement).checked).toBe(false);
    for (const name of ["Attributes", "Lore", "Skins & cosmetics", "Pro play", "Abilities"]) {
      expect((screen.getByLabelText(name) as HTMLInputElement).checked).toBe(true);
    }
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("reports each change with the rest of the settings kept", () => {
    const onChange = vi.fn();
    render(<SettingsForm settings={DEFAULT_LOBBY_SETTINGS} editable onChange={onChange} />);
    fireEvent.change(screen.getByLabelText("Series format"), { target: { value: "bo5" } });
    expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_LOBBY_SETTINGS, format: "bo5" });
    fireEvent.change(screen.getByLabelText("Time per turn"), { target: { value: "60" } });
    expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_LOBBY_SETTINGS, turnSeconds: 60 });
    fireEvent.click(screen.getByLabelText(/Steals/));
    expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_LOBBY_SETTINGS, steals: true });
    fireEvent.click(screen.getByLabelText("Pro play"));
    expect(onChange).toHaveBeenLastCalledWith({
      ...DEFAULT_LOBBY_SETTINGS,
      families: ["attributes", "lore", "cosmetics", "kit"],
    });
  });

  it("locks the last two families and says why", () => {
    const onChange = vi.fn();
    render(<SettingsForm settings={twoFamilies} editable onChange={onChange} />);
    const lore = screen.getByLabelText("Lore") as HTMLInputElement;
    expect(lore.disabled).toBe(true);
    expect((screen.getByLabelText("Abilities") as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText("Attributes") as HTMLInputElement).disabled).toBe(false);
    expect(screen.getByRole("note").textContent).toContain("At least 2 families");
    fireEvent.click(lore);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("keeps families in a fixed order when one is turned back on", () => {
    const onChange = vi.fn();
    render(<SettingsForm settings={twoFamilies} editable onChange={onChange} />);
    fireEvent.click(screen.getByLabelText("Attributes"));
    expect(onChange).toHaveBeenCalledWith({
      ...twoFamilies,
      families: ["attributes", "lore", "kit"],
    });
  });

  it("is read-only for the guest", () => {
    render(<SettingsForm settings={DEFAULT_LOBBY_SETTINGS} editable={false} onChange={() => {}} />);
    expect((screen.getByLabelText("Series format") as HTMLSelectElement).matches(":disabled")).toBe(
      true,
    );
    expect(screen.getByText("Only the host can change these and start the game.")).toBeTruthy();
  });
});
