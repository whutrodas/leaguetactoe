import { loadGameData } from "@leaguetactoe/data";
import { DEFAULT_LOBBY_SETTINGS, GameStateSchema, type LobbySettings } from "@leaguetactoe/shared";
import { describe, expect, it } from "vitest";
import { indexGameData } from "./dataset.js";
import { Game, NEXT_ROUND_DELAY_MS } from "./game.js";

const indexed = indexGameData(loadGameData());

/** A repeatable stand-in for Math.random. */
function sequence(values: number[]) {
  let i = 0;
  return () => values[i++ % values.length] as number;
}

const start = (settings: Partial<LobbySettings> = {}, random = sequence([0.2, 0.9])) =>
  Game.start({ ...DEFAULT_LOBBY_SETTINGS, ...settings }, indexed, 1000, random);

/** A champion that fits `cell` and is not in `avoid`. */
function rightFor(game: Game, cell: number, avoid: string[] = []): string {
  const id = game.answersForCell(cell).find((candidate) => !avoid.includes(candidate));
  if (!id) throw new Error(`no champion for cell ${cell}`);
  return id;
}

/** A champion that does not fit `cell`. */
function wrongFor(game: Game, cell: number): string {
  const fits = new Set(game.answersForCell(cell));
  const id = indexed.data.champions.find((champion) => !fits.has(champion.id))?.id;
  if (!id) throw new Error("every champion fits");
  return id;
}

describe("starting", () => {
  it("builds a 3x3 grid with the lobby's settings and a 30 s timer", () => {
    const game = start();
    expect(game.round.status).toBe("playing");
    expect(game.round.rowIds).toHaveLength(3);
    expect(new Set([...game.round.rowIds, ...game.round.colIds]).size).toBe(6);
    expect(game.round.deadline).toBe(1000 + 30_000);
    expect(game.series.format).toBe("bo1");
    for (let cell = 0; cell < 9; cell++) {
      expect(game.answersForCell(cell).length).toBeGreaterThanOrEqual(3);
    }
  });

  it("uses the seat the random numbers pick as the starting player", () => {
    expect(start({}, sequence([0.2, 0.1])).round.turn).toBe(0);
    expect(start({}, sequence([0.2, 0.9])).round.turn).toBe(1);
  });

  it("gives steals when the lobby has them on, with more answers per cell", () => {
    const game = start({ steals: true });
    expect(game.round.stealsLeft).toEqual([3, 3]);
    for (let cell = 0; cell < 9; cell++) {
      expect(game.answersForCell(cell).length).toBeGreaterThanOrEqual(5);
    }
  });

  it("only uses the families the lobby enabled", () => {
    const game = start({ families: ["lore", "kit"] });
    const ids = [...game.round.rowIds, ...game.round.colIds];
    const families = new Set(
      ids.map((id) => indexed.data.categories.find((c) => c.id === id)?.family),
    );
    expect([...families].every((f) => f === "lore" || f === "kit")).toBe(true);
  });

  it("fails clearly when no grid is possible", () => {
    expect(() => start({ families: ["lore", "lore"] })).toThrow();
  });
});

describe("what a player can see", () => {
  it("matches the strict game state schema, so it has no answer lists", () => {
    const game = start();
    for (const seat of [0, 1] as const) {
      expect(GameStateSchema.safeParse(game.view(seat, 5000)).success).toBe(true);
    }
    expect(game.view(1, 5000).seat).toBe(1);
    expect(game.view(0, 5000).serverTime).toBe(5000);
  });

  it("never contains a champion before it is claimed", () => {
    const game = start();
    const json = JSON.stringify(game.view(0, 1000));
    for (let cell = 0; cell < 9; cell++) {
      for (const id of game.answersForCell(cell)) expect(json).not.toContain(`"${id}"`);
    }
  });

  it("shows only the category label keys, not their members", () => {
    const view = start().view(0, 1000);
    expect(Object.keys(view.round?.rows[0] ?? {}).sort()).toEqual(["family", "id", "labelKey"]);
  });
});

describe("turns", () => {
  it("claims a cell for the player whose turn it is and passes the turn", () => {
    const game = start();
    const seat = game.round.turn;
    const champion = rightFor(game, 4);
    const outcome = game.answer(seat, 4, champion, 2000);
    expect(outcome).toMatchObject({
      ok: true,
      changed: true,
      turn: { seat, cell: 4, championId: champion, outcome: "claimed" },
    });
    expect(game.round.cells[4]).toEqual({ owner: seat, championId: champion });
    expect(game.round.turn).not.toBe(seat);
    expect(game.deadline).toBe(2000 + 30_000);
  });

  it("loses the turn on a wrong answer", () => {
    const game = start();
    const seat = game.round.turn;
    const outcome = game.answer(seat, 0, wrongFor(game, 0), 2000);
    expect(outcome).toMatchObject({ ok: true, turn: { outcome: "wrong" } });
    expect(game.round.cells[0]?.owner).toBeNull();
    expect(game.round.turn).not.toBe(seat);
  });

  it("only lets the current player act", () => {
    const game = start();
    const other = game.round.turn === 0 ? 1 : 0;
    const outcome = game.answer(other, 0, rightFor(game, 0), 2000);
    expect(outcome).toMatchObject({
      ok: false,
      changed: false,
      error: { code: "illegal-action", message: "It is not your turn" },
    });
    expect(game.round.cells[0]?.owner).toBeNull();
  });

  it("refuses an unknown champion without costing the turn", () => {
    const game = start();
    const seat = game.round.turn;
    expect(game.answer(seat, 0, "NotAChampion", 2000)).toMatchObject({ ok: false, changed: false });
    expect(game.round.turn).toBe(seat);
  });

  it("passes the turn when the timer runs out", () => {
    const game = start();
    const seat = game.round.turn;
    expect(game.tick(1000 + 29_999)).toMatchObject({ ok: true, changed: false, turn: null });
    expect(game.tick(1000 + 30_000)).toMatchObject({
      ok: true,
      changed: true,
      turn: { seat, cell: null, championId: null, outcome: "timeout" },
    });
    expect(game.round.turn).not.toBe(seat);
    expect(game.deadline).toBe(1000 + 30_000 + 30_000);
  });

  it("counts a late answer as a timeout", () => {
    const game = start();
    const seat = game.round.turn;
    const outcome = game.answer(seat, 0, rightFor(game, 0), 1000 + 31_000);
    expect(outcome).toMatchObject({ ok: true, turn: { seat, outcome: "timeout" } });
    expect(game.round.cells[0]?.owner).toBeNull();
  });

  it("keeps a timeout that happened before a refused action", () => {
    const game = start();
    const seat = game.round.turn;
    const outcome = game.answer(seat === 0 ? 1 : 0, 0, rightFor(game, 0), 1000 + 31_000);
    // The other player's answer is applied on the new turn, so it works.
    expect(outcome).toMatchObject({ ok: true, turn: { outcome: "claimed" } });
    expect(game.round.turn).toBe(seat);
  });
});

describe("finishing", () => {
  /** Seat `winner` claims cells 0, 1, 2 while the other player misses. */
  function playToWin(game: Game) {
    const winner = game.round.turn;
    const used: string[] = [];
    for (const cell of [0, 1, 2]) {
      const champion = rightFor(game, cell, used);
      used.push(champion);
      expect(game.answer(winner, cell, champion, 2000).ok).toBe(true);
      if (cell < 2) {
        expect(game.answer(game.round.turn, 8, wrongFor(game, 8), 2000).ok).toBe(true);
      }
    }
    return winner;
  }

  it("records the win in the series and ends a Bo1", () => {
    const game = start();
    const winner = playToWin(game);
    expect(game.round.status).toBe("won");
    expect(game.round.winner).toBe(winner);
    expect(game.series).toMatchObject({ status: "finished", winner, endedBy: "score" });
    expect(game.series.wins[winner]).toBe(1);
    expect(game.deadline).toBeNull();
  });

  it("keeps a Bo3 going after one round", () => {
    const game = start({ format: "bo3" });
    playToWin(game);
    expect(game.series.status).toBe("playing");
    expect(game.series.roundsPlayed).toBe(1);
  });

  it("stops the timer once the round is over", () => {
    const game = start();
    playToWin(game);
    expect(game.tick(10 ** 9)).toMatchObject({ ok: true, changed: false });
  });
});

describe("steals", () => {
  it("takes an opponent's cell with a different valid champion", () => {
    const game = start({ steals: true });
    const first = game.round.turn;
    const second = first === 0 ? 1 : 0;
    const champion = rightFor(game, 4);
    game.answer(first, 4, champion, 2000);
    const stolen = rightFor(game, 4, [champion]);
    expect(game.steal(second, 4, stolen, 2000)).toMatchObject({
      ok: true,
      turn: { outcome: "stolen", seat: second, cell: 4 },
    });
    expect(game.round.cells[4]?.owner).toBe(second);
    expect(game.round.stealsLeft[second]).toBe(2);
    // The replaced champion is off the board but still can't be played.
    expect(game.view(first, 2000).round?.usedChampionIds).toEqual([champion, stolen]);
  });

  it("is refused when the lobby has steals off", () => {
    const game = start();
    const first = game.round.turn;
    game.answer(first, 4, rightFor(game, 4), 2000);
    expect(game.steal(first === 0 ? 1 : 0, 4, rightFor(game, 4), 2000)).toMatchObject({
      ok: false,
      error: { message: "Steals are not enabled in this lobby" },
    });
  });
});

describe("draw offers", () => {
  it("are refused early, and end the round once available and accepted", () => {
    const game = start();
    expect(game.offerDraw(game.round.turn, 2000)).toMatchObject({
      ok: false,
      error: { message: "A draw can't be offered yet", reason: "not-available" },
    });
    // Burn 8 turns with wrong answers.
    for (let i = 0; i < 8; i++) game.answer(game.round.turn, 0, wrongFor(game, 0), 2000);
    const offerer = game.round.turn;
    const responder = offerer === 0 ? 1 : 0;
    expect(game.offerDraw(offerer, 2000)).toMatchObject({ ok: true, changed: true });
    expect(game.respondToDraw(responder, true, 2000)).toMatchObject({ ok: true, changed: true });
    expect(game.round.status).toBe("draw");
    expect(game.series.draws).toBe(1);
  });

  it("tell the client when an offer would be accepted", () => {
    const game = start();
    expect(game.view(0, 2000).round?.canOfferDraw).toBe(false);
    for (let i = 0; i < 8; i++) game.answer(game.round.turn, 0, wrongFor(game, 0), 2000);
    const offerer = game.round.turn;
    const responder = offerer === 0 ? 1 : 0;
    expect(game.view(offerer, 2000).round?.canOfferDraw).toBe(true);
    game.offerDraw(offerer, 2000);
    expect(game.view(offerer, 2000).round?.canOfferDraw).toBe(false);
    // Declined: no second offer in the same turn.
    game.respondToDraw(responder, false, 2000);
    expect(game.view(offerer, 2000).round?.canOfferDraw).toBe(false);
  });

  it("can only be offered by the player whose turn it is", () => {
    const game = start();
    for (let i = 0; i < 8; i++) game.answer(game.round.turn, 0, wrongFor(game, 0), 2000);
    const other = game.round.turn === 0 ? 1 : 0;
    expect(game.offerDraw(other, 2000)).toMatchObject({
      ok: false,
      error: { message: "It is not your turn" },
    });
  });
});

describe("after a round", () => {
  it("starts a new grid after the pause in a Bo3", () => {
    const game = start({ format: "bo3" });
    const firstRows = game.round.rowIds;
    playToWin(game);
    expect(game.deadline).toBe(2000 + NEXT_ROUND_DELAY_MS);
    expect(game.view(0, 2000).nextRoundAt).toBe(2000 + NEXT_ROUND_DELAY_MS);
    expect(game.tick(2000 + NEXT_ROUND_DELAY_MS - 1).changed).toBe(false);
    expect(game.tick(2000 + NEXT_ROUND_DELAY_MS).changed).toBe(true);
    expect(game.round.status).toBe("playing");
    expect(game.round.cells.every((c) => c.owner === null)).toBe(true);
    expect([...game.round.rowIds, ...game.round.colIds]).not.toEqual([
      ...firstRows,
      ...game.round.colIds,
    ]);
    expect(game.view(0, 0).nextRoundAt).toBeNull();
  });

  it("reveals one example for each open cell only once the round is over", () => {
    const game = start();
    expect(game.reveal()).toBeNull();
    playToWin(game);
    const revealed = game.reveal() ?? [];
    const open = game.round.cells.flatMap((c, i) => (c.owner === null ? [i] : []));
    expect(revealed.map((r) => r.cell)).toEqual(open);
    for (const r of revealed) expect(game.answersForCell(r.cell)).toContain(r.championId);
  });
});

describe("forfeit", () => {
  it("gives the series to the opponent, even mid-round, and stops the clock", () => {
    const game = start({ format: "bo3" });
    expect(game.forfeit(0)).toMatchObject({ ok: true, changed: true });
    expect(game.series).toMatchObject({ status: "finished", winner: 1, forfeitedBy: 0 });
    expect(game.deadline).toBeNull();
    expect(game.view(0, 2000).round?.deadline).toBeNull();
    expect(game.tick(10 ** 9).changed).toBe(false);
  });

  it("refuses further moves and a second forfeit", () => {
    const game = start();
    game.forfeit(1);
    expect(game.answer(game.round.turn, 0, rightFor(game, 0), 2000).ok).toBe(false);
    expect(game.offerDraw(game.round.turn, 2000).ok).toBe(false);
    expect(game.forfeit(0).ok).toBe(false);
  });
});

describe("rematch", () => {
  it("needs both players, then starts a new series with a new grid", () => {
    const game = start();
    playToWin(game);
    const rows = game.round.rowIds;
    expect(game.voteRematch(0, 3000, Math.random)).toMatchObject({ ok: true });
    expect(game.view(1, 3000).rematch).toEqual([0]);
    expect(game.series.status).toBe("finished");
    game.voteRematch(0, 3000, Math.random);
    expect(game.series.status).toBe("finished");

    game.voteRematch(1, 3000, Math.random);
    expect(game.series).toMatchObject({ status: "playing", roundsPlayed: 0, wins: [0, 0] });
    expect(game.round.status).toBe("playing");
    expect(game.round.rowIds).not.toEqual(rows);
    expect(game.view(0, 3000).rematch).toEqual([]);
  });

  it("is refused while the series is on and after a forfeit", () => {
    const game = start({ format: "bo3" });
    expect(game.voteRematch(0, 2000, Math.random).ok).toBe(false);
    game.forfeit(1);
    expect(game.voteRematch(0, 2000, Math.random)).toMatchObject({
      ok: false,
      error: { message: "Nobody is left to play a rematch" },
    });
  });
});

function playToWin(game: Game) {
  const winner = game.round.turn;
  const used: string[] = [];
  for (const cell of [0, 1, 2]) {
    const champion = rightFor(game, cell, used);
    used.push(champion);
    game.answer(winner, cell, champion, 2000);
    if (cell < 2) game.answer(game.round.turn, 8, wrongFor(game, 8), 2000);
  }
  return winner;
}
