// @vitest-environment jsdom
import {
  DEFAULT_LOBBY_SETTINGS,
  type LobbyState,
  type ServerToClientEvents,
} from "@leaguetactoe/shared";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "../i18n/index.js";
import * as connection from "../lib/connection.js";
import { lobbyStore } from "../lib/lobbyStore.js";
import { loadSession, saveSession } from "../lib/session.js";
import { LobbyPage } from "./LobbyPage.js";

vi.mock("../lib/connection.js", () => ({
  request: vi.fn(),
  enterLobby: vi.fn(),
  leaveLobby: vi.fn(),
  // The chat panel in the waiting room loads the champion list from here.
  SERVER_URL: "",
}));
const request = vi.mocked(connection.request);
const enterLobby = vi.mocked(connection.enterLobby);
const leaveLobby = vi.mocked(connection.leaveLobby);

// The store listens to a socket; this one lets a test play the server.
const handlers: Record<string, (payload: never) => void> = {};
lobbyStore.attach({
  on: (event: string, fn: (payload: never) => void) => (handlers[event] = fn),
} as never);
const server = <E extends keyof ServerToClientEvents>(
  event: E,
  payload: Parameters<ServerToClientEvents[E]>[0],
) => act(() => handlers[event]?.(payload as never));

const state = (patch: Partial<LobbyState> = {}): LobbyState => ({
  code: "ABC234",
  status: "waiting",
  settings: DEFAULT_LOBBY_SETTINGS,
  players: [{ seat: 0, name: "Ana", connected: true, host: true }],
  ...patch,
});
const withGuest = state({
  players: [
    { seat: 0, name: "Ana", connected: true, host: true },
    { seat: 1, name: "Bo", connected: true, host: false },
  ],
});

function renderPage(path = "/l/ABC234") {
  return render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/l/:code" element={<LobbyPage />} />
          <Route path="/" element={<p>home</p>} />
        </Routes>
      </MemoryRouter>
    </I18nextProvider>,
  );
}

beforeEach(async () => {
  localStorage.clear();
  lobbyStore.reset();
  request.mockReset();
  request.mockResolvedValue({ ok: true } as never);
  enterLobby.mockReset();
  leaveLobby.mockReset();
  leaveLobby.mockResolvedValue({ ok: true });
  await i18n.changeLanguage("en");
});
afterEach(cleanup);

describe("waiting room as host", () => {
  beforeEach(() => {
    saveSession({ code: "ABC234", seat: 0, token: "t" });
    lobbyStore.seat({ code: "ABC234", seat: 0 });
  });

  it("shows the code, the share link and a QR code", async () => {
    renderPage();
    server("lobby:state", state());
    expect(screen.getByLabelText("Lobby code").textContent).toBe("ABC234");
    expect((screen.getByLabelText("Lobby link") as HTMLInputElement).value).toBe(
      `${window.location.origin}/l/ABC234`,
    );
    expect(await screen.findByRole("img", { name: "QR code for the lobby link" })).toBeTruthy();
  });

  it("copies the link", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderPage();
    server("lobby:state", state());
    fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
    await screen.findByRole("button", { name: "Copied!" });
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/l/ABC234`);
  });

  it("shows when the opponent joins and then lets the host start", async () => {
    renderPage();
    server("lobby:state", state());
    expect(screen.getByText("Waiting for an opponent…")).toBeTruthy();
    const start = screen.getByRole("button", { name: "Start game" }) as HTMLButtonElement;
    expect(start.disabled).toBe(true);
    // The empty seat already says it: no second "you need an opponent" line.
    expect(screen.queryByText(/need an opponent/)).toBeNull();

    server("lobby:state", withGuest);
    expect(screen.getByText("Bo")).toBeTruthy();
    expect(start.disabled).toBe(false);
    fireEvent.click(start);
    expect(request).toHaveBeenCalledWith("lobby:start", {});
  });

  it("blocks starting while the opponent is disconnected", () => {
    renderPage();
    server(
      "lobby:state",
      state({
        players: [
          { seat: 0, name: "Ana", connected: true, host: true },
          { seat: 1, name: "Bo", connected: false, host: false },
        ],
      }),
    );
    expect((screen.getByRole("button", { name: "Start game" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByText("Both players must be connected to start.")).toBeTruthy();
    expect(screen.getByText("disconnected")).toBeTruthy();
    expect(screen.queryByText("Waiting for an opponent…")).toBeNull();
  });

  it("sends changed settings to the server", () => {
    renderPage();
    server("lobby:state", state());
    fireEvent.click(screen.getByLabelText(/Steals/));
    expect(request).toHaveBeenCalledWith("lobby:settings", {
      settings: { ...DEFAULT_LOBBY_SETTINGS, steals: true },
    });
  });

  it("sends quick changes one after another, each keeping the last", async () => {
    let answer: (value: { ok: true }) => void = () => {};
    request.mockImplementation(() => new Promise((resolve) => (answer = resolve)) as never);
    const sent = () => request.mock.calls.filter(([event]) => event === "lobby:settings");
    renderPage();
    server("lobby:state", state());
    fireEvent.click(screen.getByLabelText(/Steals/));
    fireEvent.change(screen.getByLabelText("Series format"), { target: { value: "bo3" } });
    // The second change waits for the first and includes it.
    expect(sent()).toHaveLength(1);
    expect((screen.getByLabelText(/Steals/) as HTMLInputElement).checked).toBe(true);
    await act(async () => answer({ ok: true }));
    expect(request).toHaveBeenLastCalledWith("lobby:settings", {
      settings: { ...DEFAULT_LOBBY_SETTINGS, steals: true, format: "bo3" },
    });
    server(
      "lobby:state",
      state({ settings: { ...DEFAULT_LOBBY_SETTINGS, steals: true, format: "bo3" } }),
    );
    await act(async () => answer({ ok: true }));
    expect(sent()).toHaveLength(2);
    expect((screen.getByLabelText("Series format") as HTMLSelectElement).value).toBe("bo3");
  });

  it("shows why the game can't start in the player's language", async () => {
    request.mockImplementation(
      (event) =>
        Promise.resolve(
          event === "lobby:start"
            ? {
                ok: false,
                error: {
                  code: "illegal-action",
                  message: "Server text",
                  reason: "no-grid",
                },
              }
            : { ok: true },
        ) as never,
    );
    renderPage();
    server("lobby:state", withGuest);
    fireEvent.click(screen.getByRole("button", { name: "Start game" }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(
        "Couldn't build a grid with these settings. Turn on more category families or turn off steals.",
      ),
    );
  });

  it("leaves and goes home", async () => {
    renderPage();
    server("lobby:state", state());
    fireEvent.click(screen.getByRole("button", { name: "Leave lobby" }));
    await screen.findByText("home");
    expect(leaveLobby).toHaveBeenCalled();
  });

  it("stays when leaving fails", async () => {
    leaveLobby.mockResolvedValue({ ok: false, error: { code: "network" } });
    renderPage();
    server("lobby:state", state());
    fireEvent.click(screen.getByRole("button", { name: "Leave lobby" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Can't reach the server. Please try again.",
    );
    expect(screen.queryByText("home")).toBeNull();
  });
});

describe("waiting room as guest", () => {
  it("can't change settings or start", () => {
    saveSession({ code: "ABC234", seat: 1, token: "t" });
    lobbyStore.seat({ code: "ABC234", seat: 1 });
    renderPage();
    server("lobby:state", withGuest);
    expect((screen.getByLabelText("Series format") as HTMLSelectElement).matches(":disabled")).toBe(
      true,
    );
    expect((screen.getByRole("button", { name: "Start game" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByText("Only the host can change these and start the game.")).toBeTruthy();
  });
});

describe("opening a lobby link", () => {
  it("takes the saved seat back after a refresh", async () => {
    saveSession({ code: "ABC234", seat: 0, token: "secret" });
    renderPage();
    expect(request).toHaveBeenCalledWith("session:resume", { code: "ABC234", token: "secret" });
    server("lobby:state", state());
    expect(await screen.findByText("Ana")).toBeTruthy();
  });

  it("asks for a nickname when there is no saved seat, then joins", async () => {
    enterLobby.mockResolvedValue({ ok: true, data: { code: "ABC234", seat: 1, token: "t" } });
    renderPage();
    const input = await screen.findByLabelText("Nickname");
    fireEvent.change(input, { target: { value: "Bo" } });
    fireEvent.click(screen.getByRole("button", { name: "Join" }));
    await waitFor(() =>
      expect(enterLobby).toHaveBeenCalledWith({
        event: "lobby:join",
        payload: { code: "ABC234", playerName: "Bo" },
      }),
    );
    expect(loadSession()).toEqual({ code: "ABC234", seat: 1, token: "t" });
  });

  it("opens a link typed in lower case", async () => {
    saveSession({ code: "ABC234", seat: 0, token: "secret" });
    renderPage("/l/abc234");
    expect(request).toHaveBeenCalledWith("session:resume", { code: "ABC234", token: "secret" });
    server("lobby:state", state());
    expect(await screen.findByText("Ana")).toBeTruthy();
  });

  it("doesn't take the host role from a saved seat in another lobby", async () => {
    saveSession({ code: "XYZ789", seat: 0, token: "old" });
    request.mockResolvedValueOnce({
      ok: false,
      error: { code: "lobby-not-found", message: "gone" },
    });
    enterLobby.mockImplementation(() => new Promise(() => {}));
    renderPage();
    fireEvent.change(await screen.findByLabelText("Nickname"), { target: { value: "Bo" } });
    fireEvent.click(screen.getByRole("button", { name: "Join" }));
    // The server announces the lobby before it answers the join.
    server("lobby:state", withGuest);
    expect((screen.getByRole("button", { name: "Start game" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByText("Only the host can change these and start the game.")).toBeTruthy();
  });

  it("takes back a seat saved for another lobby, which must be left first", async () => {
    saveSession({ code: "XYZ789", seat: 0, token: "old" });
    leaveLobby.mockImplementation(async () => {
      lobbyStore.reset();
      localStorage.clear();
      return { ok: true };
    });
    renderPage();
    expect(request).toHaveBeenCalledWith("session:resume", { code: "XYZ789", token: "old" });
    server("lobby:state", state({ code: "XYZ789" }));
    expect(screen.getByText("You are already in lobby XYZ789.")).toBeTruthy();
    expect(screen.queryByLabelText("Nickname")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Leave lobby" }));
    expect(await screen.findByLabelText("Nickname")).toBeTruthy();
  });

  it("says why leaving the other lobby failed", async () => {
    saveSession({ code: "XYZ789", seat: 0, token: "old" });
    leaveLobby.mockResolvedValue({ ok: false, error: { code: "network" } });
    renderPage();
    server("lobby:state", state({ code: "XYZ789" }));
    fireEvent.click(screen.getByRole("button", { name: "Leave lobby" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Can't reach the server. Please try again.",
    );
    expect(screen.getByText("You are already in lobby XYZ789.")).toBeTruthy();
  });

  it("keeps the saved seat and offers a retry when the server can't be reached", async () => {
    saveSession({ code: "ABC234", seat: 0, token: "secret" });
    request.mockResolvedValueOnce({ ok: false, error: { code: "network" } });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(loadSession()).not.toBeNull();
    await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
    expect(request).toHaveBeenLastCalledWith("session:resume", { code: "ABC234", token: "secret" });
  });

  it("falls back to the nickname form when the saved seat is gone", async () => {
    saveSession({ code: "ABC234", seat: 1, token: "old" });
    request.mockResolvedValueOnce({
      ok: false,
      error: { code: "lobby-not-found", message: "gone" },
    });
    renderPage();
    await screen.findByLabelText("Nickname");
    expect(loadSession()).toBeNull();
  });

  it("tells the player when the lobby closes", async () => {
    saveSession({ code: "ABC234", seat: 1, token: "t" });
    renderPage();
    server("lobby:state", withGuest);
    server("lobby:closed", { reason: "host-left" });
    expect(await screen.findByText("The host left, so the lobby closed.")).toBeTruthy();
  });
});
