// @vitest-environment jsdom
import { DEFAULT_LOBBY_SETTINGS, type GameState, type LobbyState } from "@leaguetactoe/shared";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "../../i18n/index.js";
import * as connection from "../../lib/connection.js";
import { gameStore } from "../../lib/gameStore.js";
import { GameScreen } from "./GameScreen.js";

vi.mock("../../lib/connection.js", () => ({ request: vi.fn(), SERVER_URL: "" }));
vi.mock("../../lib/champions.js", async (original) => ({
  ...(await original<typeof import("../../lib/champions.js")>()),
  useChampions: () => ({
    version: "1.0",
    champions: [
      { id: "Ahri", name: { en: "Ahri" }, icon: "Ahri.png" },
      { id: "Garen", name: { en: "Garen" }, icon: "Garen.png" },
    ],
  }),
}));
const request = vi.mocked(connection.request);

const handlers: Record<string, (payload: never) => void> = {};
gameStore.attach({
  on: (event: string, fn: (payload: never) => void) => (handlers[event] = fn),
} as never);
const server = (event: string, payload: unknown) => act(() => handlers[event]?.(payload as never));

const lobby = (steals = false): LobbyState => ({
  code: "ABC234",
  status: "playing",
  settings: { ...DEFAULT_LOBBY_SETTINGS, steals },
  players: [
    { seat: 0, name: "Ana", connected: true, host: true },
    { seat: 1, name: "Bo", connected: true, host: false },
  ],
});

const category = (id: string, family = "attributes") => ({
  id,
  family,
  labelKey: `category.class.${id}`,
});
const empty = { owner: null, championId: null };

function game(
  patch: { round?: object; series?: object } & Omit<Partial<GameState>, "round" | "series"> = {},
): GameState {
  const { round, series, ...rest } = patch;
  return {
    seat: 0,
    series: {
      format: "bo3",
      wins: [0, 0],
      draws: 0,
      roundsPlayed: 0,
      status: "playing",
      winner: null,
      endedBy: null,
      forfeitedBy: null,
      ...series,
    },
    round: {
      rows: [category("assassin"), category("fighter"), category("mage")],
      cols: [category("marksman"), category("support"), category("tank")],
      cells: Array.from({ length: 9 }, () => empty),
      usedChampionIds: [],
      turn: 0,
      deadline: Date.now() + 30_000,
      stealsLeft: [3, 3],
      drawOffer: null,
      canOfferDraw: false,
      status: "playing",
      winner: null,
      winLine: null,
      ...round,
    },
    rematch: [],
    nextRoundAt: null,
    serverTime: Date.now(),
    ...rest,
  } as GameState;
}

const renderGame = (steals = false) =>
  render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter>
        <GameScreen lobby={lobby(steals)} />
      </MemoryRouter>
    </I18nextProvider>,
  );

beforeEach(async () => {
  gameStore.reset();
  request.mockReset();
  request.mockResolvedValue({ ok: true } as never);
  await i18n.changeLanguage("en");
});
afterEach(cleanup);

const cells = () => screen.getAllByRole("gridcell") as HTMLButtonElement[];

describe("GameScreen", () => {
  it("shows the headers, the turn, the clock and the score", () => {
    renderGame();
    server("game:state", game());
    expect(screen.getByText("Your turn")).toBeTruthy();
    expect(screen.getByRole("timer").textContent).toMatch(/^\d+ s$/);
    for (const label of ["Assassin", "Fighter", "Mage", "Marksman", "Support", "Tank"]) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    expect(screen.getByText("Best of 3")).toBeTruthy();
    expect(cells().every((c) => !c.disabled)).toBe(true);
  });

  it("shows both players' series wins and rings the one whose turn it is", () => {
    renderGame();
    server("game:state", game({ round: { turn: 1 }, series: { wins: [1, 0], roundsPlayed: 1 } }));
    const ana = screen.getByText("Ana").parentElement as HTMLElement;
    const bo = screen.getByText("Bo").parentElement as HTMLElement;
    expect(ana.className).toBe("player mine");
    expect(bo.className).toBe("player theirs active mirrored");
    expect(ana.querySelector(".player-wins")?.textContent).toBe("1");
    expect(bo.querySelector(".player-wins")?.textContent).toBe("0");
  });

  it("tints the result by the outcome", () => {
    const tone = () => (document.querySelector(".result") as HTMLElement).className;
    renderGame();
    server(
      "game:state",
      game({
        round: { status: "won", winner: 1, deadline: null },
        nextRoundAt: Date.now() + 8_000,
      }),
    );
    expect(tone()).toBe("result loss");
    server("game:state", game({ round: { status: "draw", deadline: null } }));
    expect(tone()).toBe("result draw");
    // A forfeit mid-round is a win for the player left, whatever the round shows.
    server(
      "game:state",
      game({ series: { status: "finished", winner: 0, endedBy: "forfeit", forfeitedBy: 1 } }),
    );
    expect(tone()).toBe("result win");
  });

  it("counts down to the server's deadline, not this device's clock", () => {
    renderGame();
    // The server clock runs 10 s ahead of this device and the deadline is 40 s on that clock.
    server(
      "game:state",
      game({ serverTime: Date.now() + 10_000, round: { deadline: Date.now() + 40_000 } }),
    );
    expect(screen.getByRole("timer").textContent).toBe("30 s");
  });

  it("locks the board on the opponent's turn", () => {
    renderGame();
    server("game:state", game({ round: { turn: 1 } }));
    expect(screen.getByText("Bo's turn")).toBeTruthy();
    expect(cells().every((c) => c.disabled)).toBe(true);
  });

  it("picks a cell, then a champion, and sends the answer", async () => {
    renderGame();
    server("game:state", game());
    fireEvent.click(cells()[4] as HTMLButtonElement);
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "ahr" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith("game:answer", { cell: 4, championId: "Ahri" }),
    );
  });

  it("marks claimed cells with the owner and doesn't offer them, unless stealing", () => {
    renderGame();
    server(
      "game:state",
      game({
        round: {
          cells: [
            { owner: 0, championId: "Ahri" },
            { owner: 1, championId: "Garen" },
            ...Array(7).fill(empty),
          ],
        },
      }),
    );
    expect(cells()[0]?.disabled).toBe(true);
    expect(cells()[1]?.disabled).toBe(true);
    expect(cells()[0]?.getAttribute("aria-label")).toContain("yours, Ahri");
    expect(cells()[1]?.getAttribute("aria-label")).toContain("opponent's, Garen");
  });

  it("steals an opponent's cell with game:steal when steals are on", async () => {
    renderGame(true);
    server(
      "game:state",
      game({ round: { cells: [{ owner: 1, championId: "Garen" }, ...Array(8).fill(empty)] } }),
    );
    expect(cells()[0]?.disabled).toBe(false);
    fireEvent.click(cells()[0] as HTMLButtonElement);
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "ahri" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith("game:steal", { cell: 0, championId: "Ahri" }),
    );
  });

  it("explains what happened on the last turn", () => {
    renderGame();
    server("game:state", game());
    server("game:turn-result", { seat: 1, cell: null, championId: null, outcome: "timeout" });
    expect(screen.getByText("Bo ran out of time.")).toBeTruthy();
  });

  it("shows the round result, the next-round countdown and an example for open cells", () => {
    renderGame();
    server(
      "game:state",
      game({
        round: {
          status: "won",
          winner: 0,
          deadline: null,
          winLine: [0, 1, 2],
          cells: [0, 1, 2]
            .map((i) => ({ owner: 0, championId: i === 0 ? "Ahri" : "Garen" }))
            .concat(Array(6).fill(empty)),
        },
        series: { roundsPlayed: 1, wins: [1, 0] },
        nextRoundAt: Date.now() + 8_000,
      }),
    );
    server("game:reveal", { cells: [{ cell: 5, championId: "Garen" }] });
    expect(screen.getByText("You won the round!")).toBeTruthy();
    expect(screen.getByText("Next round in 8 s")).toBeTruthy();
    expect(cells()[5]?.getAttribute("aria-label")).toContain("Garen");
  });

  it("asks both players for a rematch after the series", async () => {
    renderGame();
    server(
      "game:state",
      game({
        round: { status: "won", winner: 0, deadline: null },
        series: { status: "finished", winner: 0, endedBy: "score", wins: [2, 0], roundsPlayed: 2 },
        rematch: [1],
      }),
    );
    expect(screen.getByText("You won the series!")).toBeTruthy();
    // The series result is the only headline once the series is over.
    expect(screen.queryByText("You won the round!")).toBeNull();
    expect(screen.getByText("Bo wants a rematch.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Rematch" }));
    await waitFor(() => expect(request).toHaveBeenCalledWith("game:rematch", {}));
  });

  it("offers no rematch after a forfeit", () => {
    renderGame();
    server(
      "game:state",
      game({
        series: { status: "finished", winner: 0, endedBy: "forfeit", forfeitedBy: 1 },
        round: { deadline: null },
      }),
    );
    expect(screen.getByText("Your opponent forfeited. You win!")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Rematch" })).toBeNull();
  });

  it("asks before forfeiting", async () => {
    renderGame();
    server("game:state", game());
    fireEvent.click(screen.getByRole("button", { name: "Forfeit" }));
    expect(request).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Yes, forfeit" }));
    await waitFor(() => expect(request).toHaveBeenCalledWith("game:forfeit", {}));
  });

  it("asks in a box in place of the button, with the focus on keeping playing", () => {
    renderGame();
    server("game:state", game());
    fireEvent.click(screen.getByRole("button", { name: "Forfeit" }));
    expect(
      screen.getByRole("region", { name: "Give up and let your opponent win the series?" }),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Forfeit" })).toBeNull();
    expect(document.activeElement?.textContent).toBe("Keep playing");
    fireEvent.click(screen.getByRole("button", { name: "Keep playing" }));
    expect(screen.getByRole("button", { name: "Forfeit" })).toBeTruthy();
    expect(request).not.toHaveBeenCalled();
  });

  it("says when the opponent left after the series, and offers no rematch", () => {
    const view = renderGame();
    server(
      "game:state",
      game({
        series: { status: "finished", winner: 0, endedBy: "score", wins: [2, 0] },
        round: { status: "won", winner: 0, deadline: null },
      }),
    );
    expect(screen.getByRole("button", { name: "Rematch" })).toBeTruthy();
    const alone = { ...lobby(), status: "finished" as const, players: lobby().players.slice(0, 1) };
    view.rerender(
      <I18nextProvider i18n={i18n}>
        <MemoryRouter>
          <GameScreen lobby={alone} />
        </MemoryRouter>
      </I18nextProvider>,
    );
    expect(screen.getByText("Bo left the lobby.")).toBeTruthy();
    // The name stays on the card, faded.
    expect((screen.getByText("Bo").parentElement as HTMLElement).className).toContain("gone");
    expect(screen.queryByRole("button", { name: "Rematch" })).toBeNull();
    expect(screen.getByRole("button", { name: "Back to home" })).toBeTruthy();
  });

  it("answers a draw offer", async () => {
    renderGame();
    server("game:state", game({ round: { turn: 1, drawOffer: 1 } }));
    expect(screen.getByText("Bo offers a draw.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith("game:draw-respond", { accept: true }),
    );
  });

  it("offers a draw only when the server says one can be offered", async () => {
    renderGame();
    server("game:state", game());
    expect(screen.queryByRole("button", { name: "Offer a draw" })).toBeNull();
    server("game:state", game({ round: { canOfferDraw: true } }));
    fireEvent.click(screen.getByRole("button", { name: "Offer a draw" }));
    await waitFor(() => expect(request).toHaveBeenCalledWith("game:draw-offer", {}));
  });

  const refuse = async (error: { code: string; message?: string; reason?: string }) => {
    request.mockResolvedValue({ ok: false, error } as never);
    renderGame();
    server("game:state", game());
    fireEvent.click(cells()[0] as HTMLButtonElement);
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "ahri" } });
    fireEvent.keyDown(input, { key: "Enter" });
    return waitFor(() => screen.getByRole("alert").textContent);
  };

  it("shows why a move was refused in the player's language, not the server's words", async () => {
    const text = await refuse({
      code: "illegal-action",
      message: "Server text",
      reason: "cell-taken",
    });
    expect(text).toBe("That cell is already taken.");
  });

  it("shows the general text for a reason the app has no text for", async () => {
    const text = await refuse({ code: "illegal-action", message: "Server text", reason: "new" });
    expect(text).toBe("That isn't possible right now.");
  });

  it("falls back to the server's words for a code the app has no text for", async () => {
    const text = await refuse({ code: "something-new", message: "Server says no" });
    expect(text).toBe("Server says no");
  });

  it("clears a refusal once the turn moves on", async () => {
    await refuse({ code: "illegal-action", reason: "cell-taken" });
    server("game:state", game({ round: { turn: 1 } }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps a champion a steal replaced marked as used", () => {
    renderGame(true);
    // Garen claimed cell 0, then Ahri stole it: Garen is off the board but still used.
    server(
      "game:state",
      game({
        round: {
          cells: [{ owner: 1, championId: "Ahri" }, ...Array(8).fill(empty)],
          usedChampionIds: ["Garen", "Ahri"],
        },
      }),
    );
    fireEvent.click(cells()[4] as HTMLButtonElement);
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "gar" } });
    expect(screen.getByRole("option").getAttribute("aria-disabled")).toBe("true");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(request).not.toHaveBeenCalled();
  });
});
