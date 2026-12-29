// @vitest-environment jsdom
import { DEFAULT_LOBBY_SETTINGS, type ChatEntry, type LobbyState } from "@leaguetactoe/shared";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "../../i18n/index.js";
import { chatStore } from "../../lib/chatStore.js";
import * as connection from "../../lib/connection.js";
import { lobbyStore } from "../../lib/lobbyStore.js";
import { ChatPanel } from "./ChatPanel.js";

vi.mock("../../lib/connection.js", () => ({ request: vi.fn(), SERVER_URL: "" }));
vi.mock("../../lib/champions.js", async (original) => ({
  ...(await original<typeof import("../../lib/champions.js")>()),
  useChampions: () => ({
    version: "1.0",
    champions: [{ id: "Ahri", name: { en: "Ahri", fr: "Ahri FR" }, icon: "Ahri.png" }],
  }),
}));
const request = vi.mocked(connection.request);

const handlers: Record<string, (payload: never) => void> = {};
chatStore.attach({
  on: (event: string, fn: (payload: never) => void) => (handlers[event] = fn),
} as never);
const server = (event: string, payload?: unknown) => act(() => handlers[event]?.(payload as never));

const lobby: LobbyState = {
  code: "ABC234",
  status: "playing",
  settings: DEFAULT_LOBBY_SETTINGS,
  players: [
    { seat: 0, name: "Ana", connected: true, host: true },
    { seat: 1, name: "Bo", connected: true, host: false },
  ],
};

const message = (id: number, seat: 0 | 1, text: string): ChatEntry => ({
  id,
  at: 0,
  kind: "message",
  seat,
  text,
});
const logEntry = (id: number, event: object): ChatEntry =>
  ({ id, at: 0, kind: "log", event }) as ChatEntry;

const renderPanel = (startOpen = true, seat: 0 | 1 = 0) =>
  render(
    <I18nextProvider i18n={i18n}>
      <ChatPanel lobby={lobby} seat={seat} startOpen={startOpen} />
    </I18nextProvider>,
  );

beforeEach(async () => {
  await i18n.changeLanguage("en");
  request.mockReset();
  act(() => chatStore.reset());
  // The store counts only the other player's messages as unread.
  lobbyStore.seat({ code: "ABC234", seat: 0 });
});
afterEach(cleanup);

describe("ChatPanel feed", () => {
  it("shows messages with who wrote them, and says so when there are none", () => {
    renderPanel();
    expect(screen.getByText("No messages yet. Say hi!")).toBeTruthy();
    server("chat:history", { entries: [message(0, 1, "good luck"), message(1, 0, "you too")] });
    expect(screen.getByText("good luck")).toBeTruthy();
    expect(screen.getByText("Bo")).toBeTruthy();
    expect(screen.getByText("you too").closest("li")?.className).toContain("mine");
    expect(screen.getByText("good luck").closest("li")?.className).toContain("theirs");
  });

  it("writes the log in words, with category and champion names", () => {
    renderPanel();
    server("chat:history", {
      entries: [
        logEntry(0, { type: "round-started", round: 1 }),
        logEntry(1, {
          type: "turn",
          outcome: "claimed",
          seat: 0,
          championId: "Ahri",
          row: "category.class.assassin",
          col: "category.class.mage",
        }),
        logEntry(2, {
          type: "turn",
          outcome: "timeout",
          seat: 1,
          championId: null,
          row: null,
          col: null,
        }),
        logEntry(3, { type: "draw-offered", seat: 1 }),
        logEntry(4, { type: "round-won", seat: 0, round: 1 }),
        logEntry(5, { type: "presence", seat: 1, change: "away" }),
      ],
    });
    expect(screen.getByText("Round 1 started")).toBeTruthy();
    expect(screen.getByText("Ana claimed Assassin × Mage with Ahri")).toBeTruthy();
    expect(screen.getByText("Bo ran out of time")).toBeTruthy();
    expect(screen.getByText("Bo offered a draw")).toBeTruthy();
    expect(screen.getByText("Ana won round 1")).toBeTruthy();
    expect(screen.getByText("Bo lost connection")).toBeTruthy();
  });

  it("says only that a guess was wrong, not what was guessed or where", () => {
    renderPanel();
    server("chat:history", {
      entries: [
        logEntry(0, {
          type: "turn",
          outcome: "wrong",
          seat: 1,
          championId: "Ahri",
          row: "category.class.assassin",
          col: "category.class.mage",
        }),
      ],
    });
    expect(screen.getByText("Bo guessed wrong")).toBeTruthy();
    expect(screen.queryByText(/Ahri|Assassin|Mage/)).toBeNull();
  });

  it("uses the player's language for the log and champion names", async () => {
    await i18n.changeLanguage("fr");
    renderPanel();
    server("chat:history", {
      entries: [
        logEntry(0, {
          type: "turn",
          outcome: "claimed",
          seat: 0,
          championId: "Ahri",
          row: "category.class.assassin",
          col: "category.class.mage",
        }),
      ],
    });
    expect(screen.getByText("Ana a pris Assassin × Mage avec Ahri FR")).toBeTruthy();
  });

  it("still names a player who left", () => {
    const { rerender } = renderPanel();
    server("chat:history", {
      entries: [logEntry(0, { type: "presence", seat: 1, change: "left" })],
    });
    rerender(
      <I18nextProvider i18n={i18n}>
        <ChatPanel lobby={{ ...lobby, players: lobby.players.slice(0, 1) }} seat={0} startOpen />
      </I18nextProvider>,
    );
    expect(screen.getByText("Bo left")).toBeTruthy();
  });

  it("shows text as plain text, never as markup", () => {
    renderPanel();
    server("chat:entry", message(0, 1, "<img src=x onerror=alert(1)> <b>hi</b>"));
    expect(document.querySelector(".chat-feed img")).toBeNull();
    expect(document.querySelector(".chat-feed b")).toBeNull();
    expect(screen.getByText("<img src=x onerror=alert(1)> <b>hi</b>")).toBeTruthy();
  });
});

describe("ChatPanel sending", () => {
  it("sends the trimmed message and clears the box", async () => {
    request.mockResolvedValue({ ok: true });
    renderPanel();
    const input = screen.getByLabelText("Message") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "  gg  " } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(request).toHaveBeenCalledWith("chat:send", { text: "gg" }));
    await waitFor(() => expect(input.value).toBe(""));
  });

  it("sends nothing for an empty message", () => {
    renderPanel();
    expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "   " } });
    expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true);
    expect(request).not.toHaveBeenCalled();
  });

  it("limits the length of a message", () => {
    renderPanel();
    expect((screen.getByLabelText("Message") as HTMLInputElement).maxLength).toBe(200);
  });

  it("explains a refusal and keeps what was typed", async () => {
    request.mockResolvedValue({
      ok: false,
      error: { code: "illegal-action", message: "x", reason: "chat-links" },
    });
    renderPanel();
    const input = screen.getByLabelText("Message") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "see example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Links aren't allowed in chat.");
    expect(input.value).toBe("see example.com");
  });
});

describe("ChatPanel mute and unread", () => {
  it("hides the other player's messages when muted, but not mine or the log", () => {
    renderPanel();
    server("chat:history", {
      entries: [
        message(0, 1, "rude words"),
        message(1, 0, "my message"),
        logEntry(2, { type: "draw-offered", seat: 1 }),
      ],
    });
    const mute = screen.getByRole("button", { name: "Mute Bo" });
    expect(mute.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(mute);
    expect(screen.queryByText("rude words")).toBeNull();
    expect(screen.getByText("my message")).toBeTruthy();
    expect(screen.getByText("Bo offered a draw")).toBeTruthy();
    expect(screen.getByText("Bo's messages are hidden.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Unmute Bo" }));
    expect(screen.getByText("rude words")).toBeTruthy();
  });

  it("shows a count of new messages while closed, and clears it on opening", () => {
    renderPanel(false);
    server("chat:entry", message(0, 1, "one"));
    server("chat:entry", message(1, 1, "two"));
    server("chat:entry", message(2, 0, "mine"));
    const toggle = screen.getByRole("button", { name: /Chat/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByLabelText("2 new messages").textContent).toBe("2");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.queryByLabelText("2 new messages")).toBeNull();
    expect(screen.getByText("two")).toBeTruthy();
  });
});
