import { otherSeat, startingSeatFor, type RoundState, type Seat } from "./round.js";

/**
 * A series is a run of rounds between the same two players. This module keeps
 * the score; the round itself lives in `RoundState`. Like the round engine it
 * is pure and immutable.
 */

export const SERIES_FORMATS = ["bo1", "bo3", "bo5", "endless"] as const;
export type SeriesFormat = (typeof SERIES_FORMATS)[number];

/** Round wins that take the series, or null when only a forfeit ends it. */
export function winsNeeded(format: SeriesFormat): number | null {
  switch (format) {
    case "bo1":
      return 1;
    case "bo3":
      return 2;
    case "bo5":
      return 3;
    case "endless":
      return null;
  }
}

export type SeriesEnd = "score" | "forfeit";

export interface SeriesState {
  readonly format: SeriesFormat;
  /** Seed for the grids. Each round uses its own seed, see `roundSeed`. */
  readonly seed: string | number;
  /** Who starts round 0. Starters alternate every round after that. */
  readonly firstSeat: Seat;
  /** Round wins per seat. */
  readonly wins: readonly [number, number];
  readonly draws: number;
  /** Rounds finished so far, draws included. Also the index of the next round. */
  readonly roundsPlayed: number;
  readonly status: "playing" | "finished";
  readonly winner: Seat | null;
  readonly endedBy: SeriesEnd | null;
  /** The player who forfeited or left. */
  readonly forfeitedBy: Seat | null;
}

export type SeriesRejection = "series-over" | "round-not-over";

export type SeriesResult =
  { ok: true; state: SeriesState } | { ok: false; reason: SeriesRejection; state: SeriesState };

export function startSeries(
  format: SeriesFormat,
  seed: string | number,
  firstSeat: Seat,
): SeriesState {
  return {
    format,
    seed,
    firstSeat,
    wins: [0, 0],
    draws: 0,
    roundsPlayed: 0,
    status: "playing",
    winner: null,
    endedBy: null,
    forfeitedBy: null,
  };
}

/** Who starts the next round. */
export function nextStartingSeat(series: SeriesState): Seat {
  return startingSeatFor(series.roundsPlayed, series.firstSeat);
}

/** A new grid for every round: the series seed plus the round index. */
export function roundSeed(series: SeriesState): string {
  return `${series.seed}:${series.roundsPlayed}`;
}

/**
 * Adds a finished round to the score. A draw counts as a played round but
 * gives nobody a point, so a Bo5 still needs 3 wins and a drawn Bo1 plays on.
 * The series ends when a player reaches the wins the format needs.
 */
export function recordRound(series: SeriesState, round: RoundState): SeriesResult {
  if (series.status === "finished") return { ok: false, reason: "series-over", state: series };
  if (round.status === "playing") return { ok: false, reason: "round-not-over", state: series };

  const wins: [number, number] = [series.wins[0], series.wins[1]];
  if (round.status === "won" && round.winner !== null) wins[round.winner] += 1;
  const played: SeriesState = {
    ...series,
    wins,
    draws: series.draws + (round.status === "draw" ? 1 : 0),
    roundsPlayed: series.roundsPlayed + 1,
  };

  const needed = winsNeeded(series.format);
  if (needed !== null) {
    const winner = ([0, 1] as const).find((seat) => wins[seat] >= needed);
    if (winner !== undefined) {
      return {
        ok: true,
        state: { ...played, status: "finished", winner, endedBy: "score" },
      };
    }
  }
  return { ok: true, state: played };
}

/**
 * A player gives up, or leaves the lobby and the grace period runs out. The
 * opponent wins the series, whatever the format and the score. Allowed at any
 * time while the series is on, including mid-round.
 */
export function forfeit(series: SeriesState, seat: Seat): SeriesResult {
  if (series.status === "finished") return { ok: false, reason: "series-over", state: series };
  return {
    ok: true,
    state: {
      ...series,
      status: "finished",
      winner: otherSeat(seat),
      endedBy: "forfeit",
      forfeitedBy: seat,
    },
  };
}

/** A series that ended on the score can be played again. After a forfeit nobody is left to play. */
export function canRematch(series: SeriesState): boolean {
  return series.status === "finished" && series.endedBy === "score";
}

/**
 * A fresh series with the same format. The player who would have started the
 * next round starts the first one, so starts keep alternating, and the seed
 * changes so the grids do too.
 */
export function rematch(series: SeriesState, seed: string | number): SeriesState | null {
  if (!canRematch(series)) return null;
  return startSeries(series.format, seed, nextStartingSeat(series));
}
