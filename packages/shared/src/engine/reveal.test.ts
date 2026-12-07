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

  it("prefers a champion that was not used in the round", () => {
    const round = { ...finishedRound(), usedChampionIds: ["a", "b", "x5", "x6"] };
    const revealed = revealUnclaimedCells(round, (cell) => [`x${cell}`, `y${cell}`]);
    expect(revealed).toEqual([
      { cell: 5, championId: "y5" },
      { cell: 6, championId: "y6" },
      { cell: 7, championId: "x7" },
      { cell: 8, championId: "x8" },
    ]);
  });

  it("falls back to a used champion when none is left, and skips a cell with no answers", () => {
    const round = { ...finishedRound(), usedChampionIds: ["x5"] };
    const revealed = revealUnclaimedCells(round, (cell) => (cell === 5 ? ["x5"] : []));
    expect(revealed).toEqual([{ cell: 5, championId: "x5" }]);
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
