import { describe, expect, it } from "vitest";
import { revealUnclaimedCells } from "./reveal.js";
import { startRound, submitAnswer, type MatchesCategory, type RoundState } from "./round.js";

const rowIds = ["r0", "r1", "r2"] as const;
const colIds = ["c0", "c1", "c2"] as const;
const matchesAll: MatchesCategory = () => true;

/** Seat 0 wins with cells 0, 1, 2; seat 1 holds 3 and 4. */
function finishedRound(): RoundState {
  let state = startRound({ rowIds, colIds, startingSeat: 0 }, 1000);
  const moves: [0 | 1, number, string][] = [
    [0, 0, "a0"],
    [1, 3, "b3"],
    [0, 1, "a1"],
    [1, 4, "b4"],
    [0, 2, "a2"],
  ];
  for (const [seat, cell, championId] of moves) {
    const result = submitAnswer(state, { seat, cell, championId }, 1000, matchesAll);
    if (!result.ok) throw new Error(result.reason);
    state = result.state;
  }
  return state;
}

const answers = (cell: number) => [`used${cell}`, `x${cell}`, `y${cell}`];

describe("revealUnclaimedCells", () => {
  it("gives one example for every cell nobody claimed", () => {
    const revealed = revealUnclaimedCells(finishedRound(), answers);
    expect(revealed?.map((r) => r.cell)).toEqual([5, 6, 7, 8]);
    expect(revealed?.every((r) => r.championId.endsWith(String(r.cell)))).toBe(true);
  });

  it("is only computed after the round ends", () => {
    const open = startRound({ rowIds, colIds, startingSeat: 0 }, 1000);
    expect(revealUnclaimedCells(open, answers)).toBeNull();
  });

  it("never shows a champion that was used in the round", () => {
    const round = { ...finishedRound(), usedChampionIds: ["a", "b", "x5", "x6"] };
    const revealed = revealUnclaimedCells(round, (cell) => [`x${cell}`, `y${cell}`]);
    expect(revealed).toEqual([
      { cell: 5, championId: "y5" },
      { cell: 6, championId: "y6" },
      { cell: 7, championId: "x7" },
      { cell: 8, championId: "x8" },
    ]);
  });

  it("skips a cell whose only answers were already used, or that has none", () => {
    const round = { ...finishedRound(), usedChampionIds: ["x5"] };
    const revealed = revealUnclaimedCells(round, (cell) => (cell === 5 ? ["x5"] : []));
    expect(revealed).toEqual([]);
  });

  it("leaves out champions guessed wrong in the round", () => {
    let round = startRound({ rowIds, colIds, startingSeat: 0 }, 1000);
    const wrong = submitAnswer(round, { seat: 0, cell: 5, championId: "x5" }, 1000, () => false);
    if (!wrong.ok) throw new Error(wrong.reason);
    round = { ...finishedRound(), guessedChampionIds: wrong.state.guessedChampionIds };
    const revealed = revealUnclaimedCells(round, (cell) => [`x${cell}`, `y${cell}`]);
    expect(revealed?.find((r) => r.cell === 5)).toEqual({ cell: 5, championId: "y5" });
  });

  it("shows each champion for one cell only", () => {
    const revealed = revealUnclaimedCells(finishedRound(), () => ["shared", "other5", "other6"]);
    const ids = revealed?.map((r) => r.championId) ?? [];
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter((id) => id === "shared")).toHaveLength(1);
  });

  it("works for a game saved before wrong guesses were kept", () => {
    const saved: RoundState = { ...finishedRound() };
    delete (saved as { guessedChampionIds?: readonly string[] }).guessedChampionIds;
    expect(revealUnclaimedCells(saved, answers)?.map((r) => r.cell)).toEqual([5, 6, 7, 8]);
  });

  it("lets the caller choose among the candidates", () => {
    const revealed = revealUnclaimedCells(
      finishedRound(),
      answers,
      (c) => c[c.length - 1] as string,
    );
    expect(revealed?.[0]).toEqual({ cell: 5, championId: "y5" });
  });
});
