import { GridGenerationError, generateGrid, toCategoryMeta, type Grid } from "@leaguetactoe/data";
import {
  expireTurn,
  nextStartingSeat,
  recordRound,
  roundSeed,
  startRound,
  startSeries,
  submitAnswer,
  submitSteal,
  offerDraw,
  respondToDraw,
  type ErrorInfo,
  type GameState,
  type LobbySettings,
  type RoundState,
  type RoundView,
  type Seat,
  type SeriesState,
  type AnswerResult,
  type DrawResult,
} from "@leaguetactoe/shared";
import { matcherFor, type IndexedData } from "./dataset.js";

/** Tries this many seeds before giving up on building a grid. */
const GRID_ATTEMPTS = 3;

export interface TurnEvent {
  seat: Seat;
  cell: number | null;
  championId: string | null;
  outcome: "claimed" | "stolen" | "wrong" | "already-used" | "timeout";
}

/** What a game action did, for the caller to broadcast. */
export type GameOutcome =
  | { ok: true; changed: boolean; turn: TurnEvent | null }
  | { ok: false; error: ErrorInfo; changed: boolean; turn: TurnEvent | null };

const illegal = (message: string): ErrorInfo => ({ code: "illegal-action", message });

const REJECTIONS: Record<string, string> = {
  "round-over": "The round is over",
  "not-your-turn": "It is not your turn",
  "invalid-cell": "That cell does not exist",
  "cell-taken": "That cell is already taken",
  "steals-disabled": "Steals are not enabled in this lobby",
  "no-steals-left": "You have no steals left",
  "not-stealable": "You can only steal a cell your opponent holds",
  "not-available": "A draw can't be offered yet",
  "offer-pending": "A draw offer is already open",
  "already-offered": "You already offered a draw this turn",
  "no-offer": "There is no draw offer to answer",
  "own-offer": "You can't answer your own draw offer",
};

/**
 * One lobby's game: the series, the current round and its grid. The grid's
 * answer lists live here and are never put into any view sent to clients.
 */
export class Game {
  series: SeriesState;
  round: RoundState;
  private grid: Grid;

  private constructor(
    private readonly settings: LobbySettings,
    private readonly indexed: IndexedData,
    series: SeriesState,
    now: number,
  ) {
    this.series = series;
    this.grid = this.buildGrid();
    this.round = this.newRound(now);
  }

  /**
   * Starts a series with the lobby's settings. Throws `GridGenerationError` if
   * no grid can be built for the chosen families.
   */
  static start(
    settings: LobbySettings,
    indexed: IndexedData,
    now: number,
    random: () => number,
  ): Game {
    const seed = Math.floor(random() * 2 ** 32).toString(36);
    const firstSeat: Seat = random() < 0.5 ? 0 : 1;
    return new Game(settings, indexed, startSeries(settings.format, seed, firstSeat), now);
  }

  /** Builds the grid for the next round, trying a few seeds if one fails. */
  private buildGrid(): Grid {
    let last: unknown;
    for (let attempt = 0; attempt < GRID_ATTEMPTS; attempt++) {
      try {
        return generateGrid({
          champions: this.indexed.data.champions,
          categories: this.indexed.data.categories,
          families: this.settings.families,
          steals: this.settings.steals,
          seed:
            attempt === 0 ? roundSeed(this.series) : `${roundSeed(this.series)}:retry${attempt}`,
        });
      } catch (error) {
        if (!(error instanceof GridGenerationError)) throw error;
        last = error;
      }
    }
    throw last;
  }

  private newRound(now: number): RoundState {
    return startRound(
      {
        rowIds: this.grid.rows.map((c) => c.id) as [string, string, string],
        colIds: this.grid.cols.map((c) => c.id) as [string, string, string],
        startingSeat: nextStartingSeat(this.series),
        turnMs: this.settings.turnSeconds * 1000,
        steals: this.settings.steals,
      },
      now,
    );
  }

  /** When the current turn times out, or null if no round is on. */
  get deadline(): number | null {
    return this.round.deadline;
  }

  /** Valid champion ids for a cell of the current grid. Server only. */
  answersForCell(cell: number): readonly string[] {
    return this.grid.cells[Math.floor(cell / 3)]?.[cell % 3] ?? [];
  }

  /** Applies the result of an engine call: stores the state, records a finished round. */
  private apply(next: RoundState): boolean {
    const changed = next !== this.round;
    const wasPlaying = this.round.status === "playing";
    this.round = next;
    if (wasPlaying && next.status !== "playing") {
      const recorded = recordRound(this.series, next);
      if (recorded.ok) this.series = recorded.state;
    }
    return changed;
  }

  private checkChampion(championId: string): ErrorInfo | null {
    return this.indexed.championIds.has(championId) ? null : illegal("Unknown champion");
  }

  private play(
    seat: Seat,
    cell: number,
    championId: string,
    now: number,
    steal: boolean,
  ): GameOutcome {
    const unknown = this.checkChampion(championId);
    if (unknown) return { ok: false, error: unknown, changed: false, turn: null };
    const submit = steal ? submitSteal : submitAnswer;
    const result: AnswerResult = submit(
      this.round,
      { seat, cell, championId },
      now,
      matcherFor(this.indexed),
    );
    const before = this.round;
    const changed = this.apply(result.state);
    if (!result.ok) {
      // A timeout may have been applied before the action was refused.
      const timedOut = changed && result.state.turnCount > before.turnCount;
      return {
        ok: false,
        error: illegal(REJECTIONS[result.reason] ?? "Not allowed"),
        changed,
        turn: timedOut
          ? { seat: before.turn, cell: null, championId: null, outcome: "timeout" }
          : null,
      };
    }
    const turn: TurnEvent =
      result.outcome === "timeout"
        ? { seat, cell: null, championId: null, outcome: "timeout" }
        : { seat, cell, championId, outcome: result.outcome };
    return { ok: true, changed, turn };
  }

  answer(seat: Seat, cell: number, championId: string, now: number): GameOutcome {
    return this.play(seat, cell, championId, now, false);
  }

  steal(seat: Seat, cell: number, championId: string, now: number): GameOutcome {
    return this.play(seat, cell, championId, now, true);
  }

  private draw(result: DrawResult): GameOutcome {
    const before = this.round;
    const changed = this.apply(result.state);
    const timedOut = changed && result.state.turnCount > before.turnCount;
    const turn: TurnEvent | null = timedOut
      ? { seat: before.turn, cell: null, championId: null, outcome: "timeout" }
      : null;
    if (!result.ok) {
      return {
        ok: false,
        error: illegal(REJECTIONS[result.reason] ?? "Not allowed"),
        changed,
        turn,
      };
    }
    return { ok: true, changed, turn };
  }

  offerDraw(seat: Seat, now: number): GameOutcome {
    return this.draw(offerDraw(this.round, seat, now));
  }

  respondToDraw(seat: Seat, accept: boolean, now: number): GameOutcome {
    return this.draw(respondToDraw(this.round, seat, accept, now));
  }

  /** Ends the turn if its deadline passed. Called by the server's timer. */
  tick(now: number): GameOutcome {
    const before = this.round;
    const changed = this.apply(expireTurn(this.round, now));
    return {
      ok: true,
      changed,
      turn: changed
        ? { seat: before.turn, cell: null, championId: null, outcome: "timeout" }
        : null,
    };
  }

  /** What `seat` is allowed to see. Has no answer lists. */
  view(seat: Seat, now: number): GameState {
    const r = this.round;
    const round: RoundView = {
      rows: this.grid.rows.map(toCategoryMeta) as RoundView["rows"],
      cols: this.grid.cols.map(toCategoryMeta) as RoundView["cols"],
      cells: r.cells.map(({ owner, championId }) => ({ owner, championId })),
      turn: r.turn,
      deadline: r.deadline,
      stealsLeft: [r.stealsLeft[0], r.stealsLeft[1]],
      drawOffer: r.drawOffer,
      status: r.status,
      winner: r.winner,
      winLine: r.winLine ? [r.winLine[0], r.winLine[1], r.winLine[2]] : null,
    };
    const s = this.series;
    return {
      seat,
      series: {
        format: s.format,
        wins: [s.wins[0], s.wins[1]],
        draws: s.draws,
        roundsPlayed: s.roundsPlayed,
        status: s.status,
        winner: s.winner,
        endedBy: s.endedBy,
        forfeitedBy: s.forfeitedBy,
      },
      round,
      serverTime: now,
    };
  }
}
