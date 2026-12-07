import { describe, expect, it } from "vitest";
import {
  DEFAULT_TURN_MS,
  WIN_LINES,
  emptyCells,
  expireTurn,
  isTurnExpired,
  otherSeat,
  startRound,
  startingSeatFor,
  STEALS_PER_PLAYER,
  canOfferDraw,
  offerDraw,
  respondToDraw,
  submitAnswer,
  submitSteal,
  timeLeft,
  type MatchesCategory,
  type RoundState,
  type Seat,
} from "./round.js";

const rowIds = ["r0", "r1", "r2"] as const;
const colIds = ["c0", "c1", "c2"] as const;

/** Champion "x<row><col>" fits exactly that cell's row and column. */
const matches: MatchesCategory = (championId, categoryId) => {
  if (championId.startsWith("any")) return true;
  const [, row, col] = championId;
  return categoryId === `r${row}` || categoryId === `c${col}`;
};

const start = (startingSeat: Seat = 0, turnMs?: number, steals?: boolean): RoundState =>
  startRound({ rowIds, colIds, startingSeat, turnMs, steals }, 1000);

function play(state: RoundState, seat: Seat, cell: number, championId: string, now = 1000) {
  const result = submitAnswer(state, { seat, cell, championId }, now, matches);
  if (!result.ok) throw new Error(`rejected: ${result.reason}`);
  return result;
}

function steal(state: RoundState, seat: Seat, cell: number, championId: string, now = 1000) {
  const result = submitSteal(state, { seat, cell, championId }, now, matches);
  if (!result.ok) throw new Error(`rejected: ${result.reason}`);
  return result;
}

const champForCell = (cell: number) => `x${Math.floor(cell / 3)}${cell % 3}`;

describe("startRound", () => {
  it("starts empty with the given player and a 30 s deadline", () => {
    const state = start(1);
    expect(state.turn).toBe(1);
    expect(state.status).toBe("playing");
    expect(state.cells).toHaveLength(9);
    expect(state.cells.every((c) => c.owner === null)).toBe(true);
    expect(state.deadline).toBe(1000 + DEFAULT_TURN_MS);
    expect(state.turnMs).toBe(30_000);
  });

  it("accepts a custom turn length and rejects a bad one", () => {
    expect(start(0, 10_000).deadline).toBe(11_000);
    expect(() => start(0, 0)).toThrow(RangeError);
    expect(() => start(0, 1.5)).toThrow(RangeError);
  });

  it("needs six different categories", () => {
    expect(() =>
      startRound({ rowIds: ["a", "b", "c"], colIds: ["c", "d", "e"], startingSeat: 0 }, 0),
    ).toThrow();
  });
});

describe("startingSeatFor", () => {
  it("alternates between rounds", () => {
    expect([0, 1, 2, 3].map((i) => startingSeatFor(i, 0))).toEqual([0, 1, 0, 1]);
    expect([0, 1, 2, 3].map((i) => startingSeatFor(i, 1))).toEqual([1, 0, 1, 0]);
  });
});

describe("submitAnswer", () => {
  it("claims the cell for a champion that fits both categories and passes the turn", () => {
    const { outcome, state } = play(start(), 0, 4, "x11", 2000);
    expect(outcome).toBe("claimed");
    expect(state.cells[4]).toEqual({ owner: 0, championId: "x11" });
    expect(state.turn).toBe(1);
    expect(state.deadline).toBe(2000 + DEFAULT_TURN_MS);
    expect(state.turnCount).toBe(1);
  });

  it("loses the turn on a wrong answer and leaves the cell empty", () => {
    const { outcome, state } = play(start(), 0, 4, "x00");
    expect(outcome).toBe("wrong");
    expect(state.cells[4]?.owner).toBeNull();
    expect(state.turn).toBe(1);
    expect(state.turnCount).toBe(1);
  });

  it("requires both categories, not just one", () => {
    // x01 fits row 0 and column 1, so it only fits one of cell 4's categories.
    expect(play(start(), 0, 4, "x01").outcome).toBe("wrong");
    expect(play(start(), 0, 4, "x10").outcome).toBe("wrong");
  });

  it("does not use up a champion on a wrong answer", () => {
    const wrong = play(start(), 0, 4, "x00").state;
    expect(wrong.usedChampionIds).toEqual([]);
    expect(play(wrong, 1, 0, "x00").outcome).toBe("claimed");
  });

  it("lets a champion claim only one cell per round and loses the turn when reused", () => {
    const first = play(start(), 0, 0, "any1").state;
    const second = play(first, 1, 1, "any1");
    expect(second.outcome).toBe("already-used");
    expect(second.state.cells[1]?.owner).toBeNull();
    expect(second.state.turn).toBe(0);
  });

  it("rejects an action from the wrong seat without changing anything", () => {
    const state = start(0);
    const result = submitAnswer(state, { seat: 1, cell: 0, championId: "x00" }, 1000, matches);
    expect(result).toEqual({ ok: false, reason: "not-your-turn", state });
  });

  it("rejects a taken cell and an invalid cell without losing the turn", () => {
    const taken = play(start(), 0, 0, "x00").state;
    const takenResult = submitAnswer(taken, { seat: 1, cell: 0, championId: "x01" }, 1000, matches);
    expect(takenResult).toMatchObject({ ok: false, reason: "cell-taken" });
    for (const cell of [-1, 9, 1.5]) {
      const result = submitAnswer(taken, { seat: 1, cell, championId: "x11" }, 1000, matches);
      expect(result).toMatchObject({ ok: false, reason: "invalid-cell", state: taken });
    }
  });

  it("never changes the state it is given", () => {
    const state = start();
    const snapshot = structuredClone(state);
    play(state, 0, 0, "x00");
    play(state, 0, 0, "x99");
    expect(state).toEqual(snapshot);
  });
});

describe("win and draw", () => {
  it("detects all 8 lines", () => {
    expect(WIN_LINES).toHaveLength(8);
    for (const line of WIN_LINES) {
      let state = start(0);
      // Seat 0 claims the line; seat 1 loses its turns with wrong answers.
      for (const [i, cell] of line.entries()) {
        state = play(state, 0, cell, champForCell(cell)).state;
        if (i < 2) state = play(state, 1, cell === 8 ? 0 : 8, "zzz").state;
      }
      expect(state.status).toBe("won");
      expect(state.winner).toBe(0);
      expect(state.winLine).toEqual(line);
      expect(state.deadline).toBeNull();
    }
  });

  it("lets seat 1 win too", () => {
    let state = start(1);
    for (const cell of [0, 1, 2]) {
      state = play(state, 1, cell, champForCell(cell)).state;
      if (cell < 2) state = play(state, 0, 8, "zzz").state;
    }
    expect(state.winner).toBe(1);
  });

  it("calls a full board with no line a draw", () => {
    // Seat 0 owns 0, 1, 5, 6, 8 and seat 1 owns 2, 3, 4, 7: no line.
    const order: [Seat, number][] = [
      [0, 0],
      [1, 2],
      [0, 1],
      [1, 3],
      [0, 5],
      [1, 4],
      [0, 6],
      [1, 7],
      [0, 8],
    ];
    let state = start(0);
    for (const [seat, cell] of order) state = play(state, seat, cell, champForCell(cell)).state;
    expect(state.status).toBe("draw");
    expect(state.winner).toBeNull();
    expect(state.winLine).toBeNull();
    expect(emptyCells(state)).toEqual([]);
  });

  it("prefers a win over a draw when the last cell completes a line", () => {
    // Seat 0 ends with 0, 1, 4, 5, 8 (diagonal 0-4-8 on the ninth cell); seat 1 has no line.
    const order: [Seat, number][] = [
      [0, 0],
      [1, 2],
      [0, 1],
      [1, 3],
      [0, 5],
      [1, 6],
      [0, 8],
      [1, 7],
      [0, 4],
    ];
    let state = start(0);
    for (const [seat, cell] of order) state = play(state, seat, cell, champForCell(cell)).state;
    expect(emptyCells(state)).toEqual([]);
    expect(state.status).toBe("won");
    expect(state.winner).toBe(0);
  });

  it("rejects answers once the round is over", () => {
    let state = start(0);
    for (const cell of [0, 1, 2]) {
      state = play(state, 0, cell, champForCell(cell)).state;
      if (cell < 2) state = play(state, 1, 8, "zzz").state;
    }
    const result = submitAnswer(state, { seat: 1, cell: 5, championId: "x12" }, 1000, matches);
    expect(result).toEqual({ ok: false, reason: "round-over", state });
  });
});

describe("turn timer", () => {
  it("counts down from a stored deadline", () => {
    const state = start(0, 10_000);
    expect(timeLeft(state, 1000)).toBe(10_000);
    expect(timeLeft(state, 6000)).toBe(5000);
    expect(timeLeft(state, 99_000)).toBe(0);
  });

  it("expires exactly at the deadline", () => {
    const state = start(0, 10_000);
    expect(isTurnExpired(state, 10_999)).toBe(false);
    expect(isTurnExpired(state, 11_000)).toBe(true);
  });

  it("loses the turn on timeout and gives the next player a fresh deadline", () => {
    const state = start(0, 10_000);
    expect(expireTurn(state, 10_999)).toBe(state);
    const next = expireTurn(state, 12_000);
    expect(next.turn).toBe(1);
    expect(next.deadline).toBe(22_000);
    expect(next.turnCount).toBe(1);
    expect(next.cells).toEqual(state.cells);
  });

  it("treats a late answer from the player who timed out as a timeout", () => {
    const state = start(0, 10_000);
    const result = play(state, 0, 0, "x00", 12_000);
    expect(result.outcome).toBe("timeout");
    expect(result.state.cells[0]?.owner).toBeNull();
    expect(result.state.turn).toBe(1);
  });

  it("applies a timeout first, then the other player's answer", () => {
    const state = start(0, 10_000);
    const result = play(state, 1, 0, "x00", 12_000);
    expect(result.outcome).toBe("claimed");
    expect(result.state.cells[0]?.owner).toBe(1);
    expect(result.state.turnCount).toBe(2);
  });

  it("keeps the timeout when the other player's late answer is rejected", () => {
    const state = play(start(0, 10_000), 0, 0, "x00").state;
    const result = submitAnswer(state, { seat: 0, cell: 0, championId: "x01" }, 20_000, matches);
    expect(result).toMatchObject({ ok: false, reason: "cell-taken" });
    expect(result.state.turn).toBe(0);
    expect(result.state.turnCount).toBe(2);
    expect(result.state.deadline).toBe(20_000 + 10_000);
  });

  it("stops the timer once the round is over", () => {
    let state = start(0);
    for (const cell of [0, 1, 2]) {
      state = play(state, 0, cell, champForCell(cell)).state;
      if (cell < 2) state = play(state, 1, 8, "zzz").state;
    }
    expect(timeLeft(state, 5000)).toBeNull();
    expect(expireTurn(state, 10 ** 9)).toBe(state);
  });
});

describe("steals", () => {
  /** Seat 0 holds cell 4 with "x11"; it is seat 1's turn. */
  const stealing = () => play(start(0, undefined, true), 0, 4, "x11").state;

  it("gives each player 3 steals when on and none when off", () => {
    expect(start(0, undefined, true).stealsLeft).toEqual([STEALS_PER_PLAYER, STEALS_PER_PLAYER]);
    expect(STEALS_PER_PLAYER).toBe(3);
    expect(start(0).stealsLeft).toEqual([0, 0]);
    expect(start(0).stealsEnabled).toBe(false);
  });

  it("takes an opponent's cell with a different valid champion", () => {
    const { outcome, state } = steal(stealing(), 1, 4, "any2");
    expect(outcome).toBe("stolen");
    expect(state.cells[4]).toEqual({ owner: 1, championId: "any2" });
    expect(state.stealsLeft).toEqual([3, 2]);
    expect(state.turn).toBe(0);
    expect(state.usedChampionIds).toEqual(["x11", "any2"]);
  });

  it("lets a stolen cell be stolen back", () => {
    const back = steal(steal(stealing(), 1, 4, "any2").state, 0, 4, "any3");
    expect(back.state.cells[4]).toEqual({ owner: 0, championId: "any3" });
    expect(back.state.stealsLeft).toEqual([2, 2]);
  });

  it("rejects the cell's own champion, which is already used, and loses the turn and the steal", () => {
    const { outcome, state } = steal(stealing(), 1, 4, "x11");
    expect(outcome).toBe("already-used");
    expect(state.cells[4]?.owner).toBe(0);
    expect(state.turn).toBe(0);
    expect(state.stealsLeft).toEqual([3, 2]);
  });

  it("loses the turn and the steal on a wrong champion, without using the champion up", () => {
    const { outcome, state } = steal(stealing(), 1, 4, "x00");
    expect(outcome).toBe("wrong");
    expect(state.cells[4]?.owner).toBe(0);
    expect(state.turn).toBe(0);
    expect(state.stealsLeft).toEqual([3, 2]);
    expect(state.usedChampionIds).toEqual(["x11"]);
  });

  it("rejects a steal on an empty cell, on your own cell, or with steals off", () => {
    const state = stealing();
    expect(submitSteal(state, { seat: 1, cell: 0, championId: "x00" }, 1000, matches)).toEqual({
      ok: false,
      reason: "not-stealable",
      state,
    });
    const own = play(state, 1, 0, "x00").state;
    const turnBack = play(own, 0, 1, "x01").state;
    expect(
      submitSteal(turnBack, { seat: 1, cell: 0, championId: "any9" }, 1000, matches),
    ).toMatchObject({ ok: false, reason: "not-stealable" });
    const off = play(start(0), 0, 4, "x11").state;
    expect(submitSteal(off, { seat: 1, cell: 4, championId: "any2" }, 1000, matches)).toEqual({
      ok: false,
      reason: "steals-disabled",
      state: off,
    });
  });

  it("rejects a steal when none are left, and does not let a plain answer take a held cell", () => {
    let state = stealing();
    // Seat 1 spends all 3 steals with a wrong champion; seat 0 takes plain turns.
    for (const cell of [0, 1, 3]) {
      const failed = steal(state, 1, 4, "x22");
      expect(failed.outcome).toBe("wrong");
      state = play(failed.state, 0, cell, champForCell(cell)).state;
    }
    expect(state.stealsLeft[1]).toBe(0);
    expect(state.turn).toBe(1);
    expect(
      submitSteal(state, { seat: 1, cell: 4, championId: "any7" }, 1000, matches),
    ).toMatchObject({
      ok: false,
      reason: "no-steals-left",
    });
    expect(
      submitAnswer(state, { seat: 1, cell: 4, championId: "any7" }, 1000, matches),
    ).toMatchObject({
      ok: false,
      reason: "cell-taken",
    });
  });

  it("wins when a steal completes a line", () => {
    // Seat 1 holds 3 and 4; seat 0 holds 5 and 0.
    let state = start(1, undefined, true);
    state = play(state, 1, 3, "x10").state;
    state = play(state, 0, 5, "x12").state;
    state = play(state, 1, 4, "x11").state;
    state = play(state, 0, 0, "x00").state;
    // Seat 1 steals cell 5 with another champion: 3, 4, 5 are seat 1's.
    const { outcome, state: won } = steal(state, 1, 5, "any5");
    expect(outcome).toBe("stolen");
    expect(won.status).toBe("won");
    expect(won.winner).toBe(1);
    expect(won.winLine).toEqual([3, 4, 5]);
    expect(won.deadline).toBeNull();
  });

  it("treats a late steal like a late answer", () => {
    const state = stealing();
    const late = steal(state, 1, 4, "any2", 100_000);
    expect(late.outcome).toBe("timeout");
    expect(late.state.cells[4]?.owner).toBe(0);
    expect(late.state.stealsLeft).toEqual([3, 3]);
  });

  it("handles the other player's steal on the new turn after a timeout", () => {
    // Seat 1 holds cell 0; seat 0's turn times out, then seat 1 steals cell 4.
    const state = play(stealing(), 1, 0, "x00").state;
    expect(state.turn).toBe(0);
    const late = steal(state, 1, 4, "any2", 100_000);
    expect(late.outcome).toBe("stolen");
    expect(late.state.cells[4]).toEqual({ owner: 1, championId: "any2" });
    expect(late.state.stealsLeft).toEqual([3, 2]);
  });
});

describe("draw offers", () => {
  /** Six turns played, 3 cells empty, no line; it is seat 0's turn. Seat 0 holds 0, 1, 5; seat 1 holds 2, 3, 4. */
  const sixTurns = (steals = false) => {
    let state = start(0, undefined, steals);
    const order: [Seat, number][] = [
      [0, 0],
      [1, 2],
      [0, 1],
      [1, 3],
      [0, 5],
      [1, 4],
    ];
    for (const [seat, cell] of order) state = play(state, seat, cell, champForCell(cell)).state;
    return state;
  };
  const ok = (r: ReturnType<typeof offerDraw>) => {
    if (!r.ok) throw new Error(`rejected: ${r.reason}`);
    return r.state;
  };

  it("is available with 3 or fewer empty cells", () => {
    const state = sixTurns();
    expect(emptyCells(state)).toHaveLength(3);
    expect(canOfferDraw(state)).toBe(true);
    expect(canOfferDraw(start())).toBe(false);
  });

  it("is available after 8 turns even with many empty cells", () => {
    let state = start(0);
    for (let i = 0; i < 7; i++) state = play(state, state.turn, 0, "zzz").state;
    expect(state.turnCount).toBe(7);
    expect(canOfferDraw(state)).toBe(false);
    state = play(state, state.turn, 0, "zzz").state;
    expect(state.turnCount).toBe(8);
    expect(emptyCells(state)).toHaveLength(9);
    expect(canOfferDraw(state)).toBe(true);
  });

  it("is refused while unavailable", () => {
    const state = start();
    expect(offerDraw(state, 0, 1000)).toEqual({ ok: false, reason: "not-available", state });
  });

  it("ends the round as a draw when the opponent accepts", () => {
    const offered = ok(offerDraw(sixTurns(), 0, 1000));
    expect(offered.drawOffer).toBe(0);
    const accepted = respondToDraw(offered, 1, true, 1000);
    expect(accepted.ok && accepted.state.status).toBe("draw");
    expect(accepted.ok && accepted.state.winner).toBeNull();
    expect(accepted.ok && accepted.state.deadline).toBeNull();
    expect(accepted.ok && accepted.state.drawOffer).toBeNull();
  });

  it("continues the round when the opponent declines", () => {
    const offered = ok(offerDraw(sixTurns(), 0, 1000));
    const declined = respondToDraw(offered, 1, false, 1000);
    expect(declined.ok && declined.state.status).toBe("playing");
    expect(declined.ok && declined.state.drawOffer).toBeNull();
    expect(declined.ok && declined.state.turn).toBe(offered.turn);
  });

  it("only lets the player whose turn it is offer", () => {
    const state = sixTurns();
    expect(state.turn).toBe(0);
    expect(offerDraw(state, 0, 1000).ok).toBe(true);
    expect(offerDraw(state, 1, 1000)).toEqual({ ok: false, reason: "not-your-turn", state });
  });

  it("checks the turn after a timed-out turn is applied", () => {
    const state = sixTurns();
    const late = offerDraw(state, 1, 999_999);
    expect(late.ok).toBe(true);
    expect(late.state.turn).toBe(1);
    expect(late.state.drawOffer).toBe(1);
  });

  it("keeps the turn timer running while an offer is open", () => {
    const state = sixTurns();
    const offered = ok(offerDraw(state, 0, 5000));
    expect(offered.deadline).toBe(state.deadline);
    const declined = respondToDraw(offered, 1, false, 6000);
    expect(declined.ok && declined.state.deadline).toBe(state.deadline);
  });

  it("allows one offer per turn", () => {
    const offered = ok(offerDraw(sixTurns(), 0, 1000));
    expect(offerDraw(offered, 0, 1000)).toMatchObject({ ok: false, reason: "offer-pending" });
    const declined = respondToDraw(offered, 1, false, 1000);
    if (!declined.ok) throw new Error("unexpected");
    expect(offerDraw(declined.state, 0, 1000)).toMatchObject({
      ok: false,
      reason: "already-offered",
    });
    const moved = play(declined.state, 0, 7, "any1").state;
    expect(moved.turn).toBe(1);
    expect(offerDraw(moved, 1, 1000).ok).toBe(true);
  });

  it("rejects answering your own offer or a missing offer", () => {
    const state = sixTurns();
    expect(respondToDraw(state, 1, true, 1000)).toMatchObject({ ok: false, reason: "no-offer" });
    const offered = ok(offerDraw(state, 0, 1000));
    expect(respondToDraw(offered, 0, true, 1000)).toMatchObject({ ok: false, reason: "own-offer" });
  });

  it("withdraws an open offer when a turn is played or times out", () => {
    const offered = ok(offerDraw(sixTurns(), 0, 1000));
    expect(play(offered, offered.turn, 7, "any1").state.drawOffer).toBeNull();
    expect(play(offered, offered.turn, 7, "zzz").state.drawOffer).toBeNull();
    const late = expireTurn(offered, 999_999);
    expect(late.drawOffer).toBeNull();
    expect(late.turnCount).toBe(offered.turnCount + 1);
  });

  it("is refused once the round is over", () => {
    const offered = ok(offerDraw(sixTurns(), 0, 1000));
    const over = respondToDraw(offered, 1, true, 1000);
    if (!over.ok) throw new Error("unexpected");
    expect(offerDraw(over.state, 0, 1000)).toMatchObject({ ok: false, reason: "round-over" });
    expect(respondToDraw(over.state, 1, true, 1000)).toMatchObject({
      ok: false,
      reason: "round-over",
    });
  });

  it("keeps an open offer when a move is rejected", () => {
    const offered = ok(offerDraw(sixTurns(), 0, 1000));
    // Cell 2 belongs to seat 1, so seat 0's answer there is rejected and no turn passes.
    const rejected = submitAnswer(offered, { seat: 0, cell: 2, championId: "any1" }, 1000, matches);
    expect(rejected).toMatchObject({ ok: false, reason: "cell-taken" });
    expect(rejected.state.drawOffer).toBe(0);
  });

  it("reports no offer when the answer comes after the turn timed out", () => {
    const offered = ok(offerDraw(sixTurns(), 0, 1000));
    const late = respondToDraw(offered, 1, true, 999_999);
    expect(late).toMatchObject({ ok: false, reason: "no-offer" });
    expect(late.state.status).toBe("playing");
    expect(late.state.turnCount).toBe(offered.turnCount + 1);
  });

  it("withdraws an open offer when a steal is played", () => {
    const state = sixTurns(true);
    expect(state.turn).toBe(0);
    const offered = ok(offerDraw(state, 0, 1000));
    // Seat 1 holds cell 2; seat 0 steals it instead of waiting for an answer.
    const result = steal(offered, 0, 2, "any8");
    expect(result.outcome).toBe("stolen");
    expect(result.state.drawOffer).toBeNull();
  });
});

describe("helpers", () => {
  it("flips seats", () => {
    expect(otherSeat(0)).toBe(1);
    expect(otherSeat(1)).toBe(0);
  });
});
