import { describe, expect, it } from "vitest";
import {
  canRematch,
  forfeit,
  nextStartingSeat,
  recordRound,
  rematch,
  roundSeed,
  startSeries,
  winsNeeded,
  type SeriesFormat,
  type SeriesState,
} from "./series.js";
import {
  startRound,
  submitAnswer,
  type MatchesCategory,
  type RoundState,
  type Seat,
} from "./round.js";

const rowIds = ["r0", "r1", "r2"] as const;
const colIds = ["c0", "c1", "c2"] as const;
const matchesAll: MatchesCategory = () => true;

function play(state: RoundState, seat: Seat, cell: number, championId: string): RoundState {
  const result = submitAnswer(state, { seat, cell, championId }, 1000, matchesAll);
  if (!result.ok) throw new Error(`rejected: ${result.reason}`);
  return result.state;
}

/** A finished round where `winner` took cells 0, 1 and 2. */
function wonRound(winner: Seat): RoundState {
  let state = startRound({ rowIds, colIds, startingSeat: winner }, 1000);
  const other: Seat = winner === 0 ? 1 : 0;
  state = play(state, winner, 0, "a0");
  state = play(state, other, 3, "b3");
  state = play(state, winner, 1, "a1");
  state = play(state, other, 4, "b4");
  state = play(state, winner, 2, "a2");
  return state;
}

/** A finished round with a full board and no line. */
function drawnRound(): RoundState {
  let state = startRound({ rowIds, colIds, startingSeat: 0 }, 1000);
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
  for (const [seat, cell] of order) state = play(state, seat, cell, `c${cell}`);
  return state;
}

const openRound = () => startRound({ rowIds, colIds, startingSeat: 0 }, 1000);

function record(series: SeriesState, round: RoundState): SeriesState {
  const result = recordRound(series, round);
  if (!result.ok) throw new Error(`rejected: ${result.reason}`);
  return result.state;
}

describe("series formats", () => {
  it("needs 1, 2 or 3 wins, and endless has no target", () => {
    expect(winsNeeded("bo1")).toBe(1);
    expect(winsNeeded("bo3")).toBe(2);
    expect(winsNeeded("bo5")).toBe(3);
    expect(winsNeeded("endless")).toBeNull();
  });
});

describe("recordRound", () => {
  it("scores a win for the round's winner", () => {
    const series = record(startSeries("bo5", 1, 0), wonRound(1));
    expect(series.wins).toEqual([0, 1]);
    expect(series.roundsPlayed).toBe(1);
    expect(series.status).toBe("playing");
  });

  it("does not count draws toward the score", () => {
    let series = startSeries("bo5", 1, 0);
    series = record(series, drawnRound());
    series = record(series, drawnRound());
    expect(series.wins).toEqual([0, 0]);
    expect(series.draws).toBe(2);
    expect(series.roundsPlayed).toBe(2);
    expect(series.status).toBe("playing");
  });

  it.each([
    ["bo1", 1],
    ["bo3", 2],
    ["bo5", 3],
  ] as [SeriesFormat, number][])("%s ends at %i wins", (format, needed) => {
    let series = startSeries(format, 1, 0);
    for (let i = 0; i < needed - 1; i++) {
      series = record(series, wonRound(0));
      expect(series.status).toBe("playing");
    }
    series = record(series, wonRound(0));
    expect(series.status).toBe("finished");
    expect(series.winner).toBe(0);
    expect(series.endedBy).toBe("score");
  });

  it("lets a Bo5 go the distance with draws in between", () => {
    let series = startSeries("bo5", 1, 0);
    for (const round of [wonRound(0), drawnRound(), wonRound(1), wonRound(1), wonRound(0)]) {
      series = record(series, round);
    }
    expect(series.status).toBe("playing");
    expect(series.wins).toEqual([2, 2]);
    series = record(series, wonRound(1));
    expect(series.winner).toBe(1);
    expect(series.roundsPlayed).toBe(6);
  });

  it("plays a drawn Bo1 on until someone wins", () => {
    let series = record(startSeries("bo1", 1, 0), drawnRound());
    expect(series.status).toBe("playing");
    series = record(series, wonRound(1));
    expect(series.winner).toBe(1);
  });

  it("never ends an endless series on the score", () => {
    let series = startSeries("endless", 1, 0);
    for (let i = 0; i < 20; i++) series = record(series, wonRound(0));
    expect(series.status).toBe("playing");
    expect(series.wins).toEqual([20, 0]);
  });

  it("rejects a round that is still on, and any round after the series ended", () => {
    const series = startSeries("bo1", 1, 0);
    expect(recordRound(series, openRound())).toEqual({
      ok: false,
      reason: "round-not-over",
      state: series,
    });
    const done = record(series, wonRound(0));
    expect(recordRound(done, wonRound(0))).toMatchObject({ ok: false, reason: "series-over" });
  });

  it("never changes the state it is given", () => {
    const series = startSeries("bo3", 1, 0);
    const snapshot = structuredClone(series);
    record(series, wonRound(0));
    expect(series).toEqual(snapshot);
  });
});

describe("grids and starting players", () => {
  it("gives every round its own seed", () => {
    let series = startSeries("endless", "abc", 0);
    const seeds = [roundSeed(series)];
    for (let i = 0; i < 3; i++) {
      series = record(series, wonRound(0));
      seeds.push(roundSeed(series));
    }
    expect(new Set(seeds).size).toBe(4);
    expect(roundSeed(startSeries("endless", "abc", 1))).toBe(seeds[0]);
    expect(roundSeed(startSeries("endless", "xyz", 0))).not.toBe(seeds[0]);
  });

  it("alternates the starting player round by round", () => {
    let series = startSeries("endless", 1, 1);
    const starters: Seat[] = [];
    for (let i = 0; i < 4; i++) {
      starters.push(nextStartingSeat(series));
      series = record(series, drawnRound());
    }
    expect(starters).toEqual([1, 0, 1, 0]);
  });
});

describe("forfeit", () => {
  it("ends the series with the opponent as winner, even mid-series", () => {
    const series = record(startSeries("bo5", 1, 0), wonRound(0));
    const result = forfeit(series, 0);
    expect(result.ok && result.state).toMatchObject({
      status: "finished",
      winner: 1,
      endedBy: "forfeit",
      forfeitedBy: 0,
    });
  });

  it("ends an endless series too", () => {
    const result = forfeit(startSeries("endless", 1, 0), 1);
    expect(result.ok && result.state.winner).toBe(0);
  });

  it("is refused once the series is over", () => {
    const done = record(startSeries("bo1", 1, 0), wonRound(0));
    expect(forfeit(done, 1)).toMatchObject({ ok: false, reason: "series-over" });
  });
});

describe("rematch", () => {
  it("offers a rematch after a Bo1 ended on the score", () => {
    const done = record(startSeries("bo1", 1, 0), wonRound(0));
    expect(canRematch(done)).toBe(true);
    const next = rematch(done, 2);
    expect(next).toMatchObject({ format: "bo1", seed: 2, status: "playing", wins: [0, 0] });
    expect(next?.firstSeat).toBe(1);
  });

  it("is not offered mid-series or after a forfeit", () => {
    const series = startSeries("bo3", 1, 0);
    expect(canRematch(series)).toBe(false);
    expect(rematch(series, 2)).toBeNull();
    const forfeited = forfeit(series, 0);
    expect(forfeited.ok && canRematch(forfeited.state)).toBe(false);
  });
});
