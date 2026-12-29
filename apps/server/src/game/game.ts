import { GridGenerationError, generateGrid, toCategoryMeta, type Grid } from "@leaguetactoe/data";
import {
  canOfferDraw,
  canRematch,
  expireTurn,
  forfeit,
  rematch,
  revealUnclaimedCells,
  type RevealedCell,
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
  type GameErrorReason,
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

/** Pause after a round ends, so players can see the result before the next grid. */
export const NEXT_ROUND_DELAY_MS = 8000;

/**
 * A game as saved between restarts. Plain JSON: the grid's categories are kept
 * as ids and looked up again on restore.
 */
export interface GameSnapshot {
  settings: LobbySettings;
  series: SeriesState;
  round: RoundState;
  grid: {
    rowIds: [string, string, string];
    colIds: [string, string, string];
    cells: string[][][];
    difficulty: number;
    minAnswers: number;
    seed: number | string;
  };
  rematchVotes: Seat[];
  nextRoundAt: number | null;
}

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

/** The English text for each reason an action is refused. */
const REJECTIONS: Record<GameErrorReason, string> = {
  "round-over": "The round is over",
  "not-your-turn": "It is not your turn",
  "invalid-cell": "That cell does not exist",
  "cell-taken": "That cell is already taken",
  "steals-disabled": "Steals are not enabled in this lobby",
  "no-steals-left": "You have no steals left",
  "not-stealable": "You can only steal a cell your opponent holds",
  "unknown-champion": "Unknown champion",
  "not-available": "A draw can't be offered yet",
  "offer-pending": "A draw offer is already open",
  "already-offered": "You already offered a draw this turn",
  "no-offer": "There is no draw offer to answer",
  "own-offer": "You can't answer your own draw offer",
  "game-not-started": "The game has not started yet",
  "game-over": "The game is over",
  "series-not-over": "The series is not over yet",
  "rematch-unavailable": "Nobody is left to play a rematch",
  "opponent-away": "Your opponent is not here for a rematch",
  "already-started": "The game has already started",
  "waiting-for-opponent": "Wait for another player to join",
  "opponent-offline": "Both players must be connected",
  "no-grid":
    "Couldn't build a grid with these settings. Turn on more category families or turn off steals.",
  "name-taken": "The other player already uses that name",
  "in-another-lobby": "Leave your current lobby first",
  disconnected: "Disconnected",
  "settings-locked": "Settings can't change once the game has started",
  "chat-links": "Links are not allowed in chat",
};

/** An `illegal-action` error with its reason, so clients can translate it. */
export const illegal = (reason: GameErrorReason): ErrorInfo => ({
  code: "illegal-action",
  message: REJECTIONS[reason],
  reason,
});

/**
 * One lobby's game: the series, the current round and its grid. The grid's
 * answer lists live here and are never put into any view sent to clients.
 */
export class Game {
  series: SeriesState;
  round: RoundState;
  private grid: Grid;
  /** Seats that asked for a rematch. */
  private rematchVotes = new Set<Seat>();
  /** When the next round starts, once a round has ended and the series goes on. */
  private nextRoundAt: number | null = null;

  private constructor(
    private readonly settings: LobbySettings,
    private readonly indexed: IndexedData,
    series: SeriesState,
    now: number,
    saved?: { grid: Grid; round: RoundState },
  ) {
    this.series = series;
    this.grid = saved?.grid ?? this.buildGrid();
    this.round = saved?.round ?? this.newRound(now);
  }

  /** The game as plain JSON, to save it. Holds the answer lists: server only. */
  toSnapshot(): GameSnapshot {
    const ids = (categories: Grid["rows"]) =>
      categories.map((c) => c.id) as [string, string, string];
    return {
      settings: this.settings,
      series: this.series,
      round: this.round,
      grid: {
        rowIds: ids(this.grid.rows),
        colIds: ids(this.grid.cols),
        cells: this.grid.cells,
        difficulty: this.grid.difficulty,
        minAnswers: this.grid.minAnswers,
        seed: this.grid.seed,
      },
      rematchVotes: [...this.rematchVotes],
      nextRoundAt: this.nextRoundAt,
    };
  }

  /**
   * Rebuilds a saved game. The clock restarts: the current turn gets its full
   * time again and a pause between rounds starts over, so the time the server
   * was down costs nobody a turn. Returns null when the grid's categories no
   * longer exist (the dataset changed in between).
   */
  static fromSnapshot(snapshot: GameSnapshot, indexed: IndexedData, now: number): Game | null {
    const byId = new Map(indexed.data.categories.map((c) => [c.id, c]));
    const lookup = (ids: readonly [string, string, string]): Grid["rows"] | null => {
      const [a, b, c] = ids.map((id) => byId.get(id));
      return a && b && c ? [a, b, c] : null;
    };
    const rows = lookup(snapshot.grid.rowIds);
    const cols = lookup(snapshot.grid.colIds);
    if (!rows || !cols) return null;
    const { cells, difficulty, minAnswers, seed } = snapshot.grid;
    const grid: Grid = { rows, cols, cells, difficulty, minAnswers, seed };
    const round: RoundState =
      snapshot.round.status === "playing" && snapshot.series.status === "playing"
        ? { ...snapshot.round, deadline: now + snapshot.round.turnMs }
        : snapshot.round;
    const game = new Game(snapshot.settings, indexed, snapshot.series, now, { grid, round });
    for (const seat of snapshot.rematchVotes) game.rematchVotes.add(seat);
    game.nextRoundAt = snapshot.nextRoundAt === null ? null : now + NEXT_ROUND_DELAY_MS;
    return game;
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

  /**
   * The grid for a round after the first. Keeps the current grid if no new one
   * can be built, so a running series never ends on a generation error.
   */
  private nextGrid(): Grid {
    try {
      return this.buildGrid();
    } catch (error) {
      if (!(error instanceof GridGenerationError)) throw error;
      return this.grid;
    }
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
    if (this.series.status === "finished") return null;
    // Between rounds the next wake-up is the start of the next round.
    return this.round.status === "playing" ? this.round.deadline : this.nextRoundAt;
  }

  /** The label keys of a cell's row and column categories, for the game log. */
  cellLabels(cell: number): { row: string; col: string } | null {
    const row = this.grid.rows[Math.floor(cell / 3)];
    const col = this.grid.cols[cell % 3];
    return row && col ? { row: row.labelKey, col: col.labelKey } : null;
  }

  /** One example answer for each cell nobody claimed, or null while the round is on. */
  reveal(choose?: (candidates: readonly string[]) => string): RevealedCell[] | null {
    return revealUnclaimedCells(this.round, (cell) => this.answersForCell(cell), choose);
  }

  /** Valid champion ids for a cell of the current grid. Server only. */
  answersForCell(cell: number): readonly string[] {
    return this.grid.cells[Math.floor(cell / 3)]?.[cell % 3] ?? [];
  }

  /** Applies the result of an engine call: stores the state, records a finished round. */
  private apply(next: RoundState, now: number): boolean {
    const changed = next !== this.round;
    const wasPlaying = this.round.status === "playing";
    this.round = next;
    if (wasPlaying && next.status !== "playing") {
      const recorded = recordRound(this.series, next);
      if (recorded.ok) this.series = recorded.state;
      this.nextRoundAt = this.series.status === "playing" ? now + NEXT_ROUND_DELAY_MS : null;
    }
    return changed;
  }

  private checkChampion(championId: string): ErrorInfo | null {
    return this.indexed.championIds.has(championId) ? null : illegal("unknown-champion");
  }

  private play(
    seat: Seat,
    cell: number,
    championId: string,
    now: number,
    steal: boolean,
  ): GameOutcome {
    if (this.series.status === "finished") {
      return { ok: false, error: illegal("game-over"), changed: false, turn: null };
    }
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
    const changed = this.apply(result.state, now);
    if (!result.ok) {
      // A timeout may have been applied before the action was refused.
      const timedOut = changed && result.state.turnCount > before.turnCount;
      return {
        ok: false,
        error: illegal(result.reason),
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

  private draw(result: DrawResult, now: number): GameOutcome {
    const before = this.round;
    const changed = this.apply(result.state, now);
    const timedOut = changed && result.state.turnCount > before.turnCount;
    const turn: TurnEvent | null = timedOut
      ? { seat: before.turn, cell: null, championId: null, outcome: "timeout" }
      : null;
    if (!result.ok) {
      return {
        ok: false,
        error: illegal(result.reason),
        changed,
        turn,
      };
    }
    return { ok: true, changed, turn };
  }

  offerDraw(seat: Seat, now: number): GameOutcome {
    if (this.series.status === "finished") return this.refuse("game-over");
    return this.draw(offerDraw(this.round, seat, now), now);
  }

  respondToDraw(seat: Seat, accept: boolean, now: number): GameOutcome {
    if (this.series.status === "finished") return this.refuse("game-over");
    return this.draw(respondToDraw(this.round, seat, accept, now), now);
  }

  private refuse(reason: GameErrorReason): GameOutcome {
    return { ok: false, error: illegal(reason), changed: false, turn: null };
  }

  /** A player gives up. The opponent wins the series. */
  forfeit(seat: Seat): GameOutcome {
    const result = forfeit(this.series, seat);
    if (!result.ok) return this.refuse("game-over");
    this.series = result.state;
    this.nextRoundAt = null;
    this.rematchVotes.clear();
    return { ok: true, changed: true, turn: null };
  }

  /**
   * A player asks to play again. Only a series that ended on the score can be
   * replayed, and both players must ask before a new one starts.
   */
  voteRematch(seat: Seat, now: number, random: () => number): GameOutcome {
    if (!canRematch(this.series)) {
      return this.refuse(
        this.series.status === "finished" ? "rematch-unavailable" : "series-not-over",
      );
    }
    this.rematchVotes.add(seat);
    if (this.rematchVotes.size === 2) {
      const next = rematch(this.series, Math.floor(random() * 2 ** 32).toString(36));
      if (!next) return this.refuse("game-over");
      this.series = next;
      this.rematchVotes.clear();
      this.grid = this.nextGrid();
      this.round = this.newRound(now);
      this.nextRoundAt = null;
    }
    return { ok: true, changed: true, turn: null };
  }

  /**
   * Called by the server's timer. Starts the next round when its pause is over,
   * or ends the turn if its deadline passed.
   */
  tick(now: number): GameOutcome {
    if (this.series.status === "finished") return { ok: true, changed: false, turn: null };
    if (this.round.status !== "playing") {
      if (this.nextRoundAt === null || now < this.nextRoundAt) {
        return { ok: true, changed: false, turn: null };
      }
      this.grid = this.nextGrid();
      this.round = this.newRound(now);
      this.nextRoundAt = null;
      return { ok: true, changed: true, turn: null };
    }
    const before = this.round;
    const changed = this.apply(expireTurn(this.round, now), now);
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
      usedChampionIds: [...r.usedChampionIds],
      turn: r.turn,
      // After a forfeit the round is stopped where it was: no clock is running.
      deadline: this.series.status === "finished" ? null : r.deadline,
      stealsLeft: [r.stealsLeft[0], r.stealsLeft[1]],
      drawOffer: r.drawOffer,
      // Mirrors the engine's checks, so the offer button only shows when it works.
      canOfferDraw:
        this.series.status === "playing" &&
        canOfferDraw(r) &&
        r.drawOffer === null &&
        r.lastDrawOfferTurn !== r.turnCount,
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
      rematch: [...this.rematchVotes],
      nextRoundAt: this.nextRoundAt,
      serverTime: now,
    };
  }
}
