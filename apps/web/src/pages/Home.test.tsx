// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "../i18n/index.js";
import * as connection from "../lib/connection.js";
import { loadSession } from "../lib/session.js";
import { Home } from "./Home.js";

vi.mock("../lib/connection.js", () => ({
  enterLobby: vi.fn(),
  leaveLobby: vi.fn(),
  getCurrentLobby: vi.fn(() => null),
  onCurrentLobbyChange: vi.fn(() => () => {}),
}));
const enterLobby = vi.mocked(connection.enterLobby);
const leaveLobby = vi.mocked(connection.leaveLobby);
const getCurrentLobby = vi.mocked(connection.getCurrentLobby);
const onCurrentLobbyChange = vi.mocked(connection.onCurrentLobbyChange);

function renderHome() {
  return render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/l/:code" element={<p>in lobby</p>} />
        </Routes>
      </MemoryRouter>
    </I18nextProvider>,
  );
}

beforeEach(async () => {
  localStorage.clear();
  enterLobby.mockReset();
  leaveLobby.mockReset();
  getCurrentLobby.mockReturnValue(null);
  await i18n.changeLanguage("en");
});
afterEach(cleanup);

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("Home", () => {
  it("explains what the game is and how to play it", () => {
    renderHome();
    expect(screen.getByRole("heading", { name: "What is League Tac Toe?" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "How to play" })).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(6);
  });

  it("asks for a nickname before creating a lobby", () => {
    renderHome();
    fireEvent.click(screen.getByRole("button", { name: "Create lobby" }));
    expect(screen.getByRole("alert").textContent).toContain("Enter a nickname");
    expect(enterLobby).not.toHaveBeenCalled();
  });

  it("creates a lobby, remembers the nickname and the session, and opens the lobby", async () => {
    enterLobby.mockResolvedValue({ ok: true, data: { code: "ABC234", seat: 0, token: "secret" } });
    renderHome();
    type("Nickname", "  Ana ");
    fireEvent.click(screen.getByRole("button", { name: "Create lobby" }));
    await screen.findByText("in lobby");
    expect(enterLobby).toHaveBeenCalledWith({
      event: "lobby:create",
      payload: { playerName: "Ana" },
    });
    expect(localStorage.getItem("ltt.nickname")).toBe("Ana");
    expect(loadSession()).toEqual({ code: "ABC234", seat: 0, token: "secret" });
  });

  it("starts with the saved nickname", () => {
    localStorage.setItem("ltt.nickname", "Bo");
    renderHome();
    expect((screen.getByLabelText("Nickname") as HTMLInputElement).value).toBe("Bo");
  });

  it("rejects a malformed code without calling the server", () => {
    renderHome();
    type("Nickname", "Bo");
    type("Lobby code", "ab1");
    fireEvent.click(screen.getByRole("button", { name: "Join" }));
    expect(screen.getByRole("alert").textContent).toContain("6-character");
    expect(enterLobby).not.toHaveBeenCalled();
  });

  it("joins with an upper-cased code", async () => {
    enterLobby.mockResolvedValue({ ok: true, data: { code: "ABC234", seat: 1, token: "t" } });
    renderHome();
    type("Nickname", "Bo");
    type("Lobby code", "abc234");
    fireEvent.click(screen.getByRole("button", { name: "Join" }));
    await screen.findByText("in lobby");
    expect(enterLobby).toHaveBeenCalledWith({
      event: "lobby:join",
      payload: { code: "ABC234", playerName: "Bo" },
    });
  });

  it("shows a readable message when the server refuses or can't be reached", async () => {
    enterLobby.mockResolvedValueOnce({
      ok: false,
      error: { code: "lobby-not-found", message: "x" },
    });
    renderHome();
    type("Nickname", "Bo");
    type("Lobby code", "ABC234");
    fireEvent.click(screen.getByRole("button", { name: "Join" }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe("No lobby with that code."),
    );

    enterLobby.mockResolvedValueOnce({ ok: false, error: { code: "network" } });
    fireEvent.click(screen.getByRole("button", { name: "Join" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Can't reach"));
  });

  it("says when the other player already uses the nickname", async () => {
    enterLobby.mockResolvedValueOnce({
      ok: false,
      error: { code: "illegal-action", message: "x", reason: "name-taken" },
    });
    renderHome();
    type("Nickname", "Ana");
    type("Lobby code", "ABC234");
    fireEvent.click(screen.getByRole("button", { name: "Join" }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(
        "The other player already uses that name.",
      ),
    );
  });

  it("saves the nickname when Enter is pressed in its field", () => {
    renderHome();
    type("Nickname", " Cy ");
    fireEvent.submit(screen.getByLabelText("Nickname"));
    expect(localStorage.getItem("ltt.nickname")).toBe("Cy");
    expect(screen.getByRole("status").textContent).toBe("Nickname saved.");
    expect(enterLobby).not.toHaveBeenCalled();
  });

  it("doesn't save an empty nickname", () => {
    renderHome();
    fireEvent.submit(screen.getByLabelText("Nickname"));
    expect(screen.getByRole("alert").textContent).toContain("Enter a nickname");
    expect(localStorage.getItem("ltt.nickname")).toBeNull();
  });

  it("asks a player who is in a lobby to leave it before creating or joining", async () => {
    let lobby: string | null = "ABC234";
    let notify = () => {};
    getCurrentLobby.mockImplementation(() => lobby);
    onCurrentLobbyChange.mockImplementation((listener) => {
      notify = listener;
      return () => {};
    });
    leaveLobby.mockImplementation(async () => {
      lobby = null;
      notify();
      return { ok: true };
    });
    renderHome();
    type("Nickname", "Bo");
    expect(screen.getByText(/You're in lobby ABC234/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to the lobby" }).getAttribute("href")).toBe(
      "/l/ABC234",
    );
    const create = screen.getByRole("button", { name: "Create lobby" }) as HTMLButtonElement;
    const join = screen.getByRole("button", { name: "Join" }) as HTMLButtonElement;
    expect(create.disabled && join.disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Leave lobby" }));
    await waitFor(() => expect(screen.queryByText(/You're in lobby/)).toBeNull());
    expect(create.disabled || join.disabled).toBe(false);
  });

  it("shows why leaving failed", async () => {
    getCurrentLobby.mockReturnValue("ABC234");
    leaveLobby.mockResolvedValue({ ok: false, error: { code: "network" } });
    renderHome();
    fireEvent.click(screen.getByRole("button", { name: "Leave lobby" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Can't reach"));
    expect(screen.getByText(/You're in lobby ABC234/)).toBeTruthy();
  });
});
