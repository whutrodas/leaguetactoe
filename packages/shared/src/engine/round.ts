/**
 * Pure state model for one round of the 3x3 game. Every function returns a new
 * state and never changes its input, so the server can own the state and the
 * client can replay it. Time is passed in (`now`, in ms), never read, so the
 * timer is testable with fake time.
 */

/** The two players, by seat. */
export type Seat = 0 | 1;

export const GRID_SIZE = 3;
export const CELL_COUNT = GRID_SIZE * GRID_SIZE;
export const DEFAULT_TURN_MS = 30_000;
/** Steals each player gets per round when steals are on. */
export const STEALS_PER_PLAYER = 3;
/** A draw can be offered once this few cells are empty... */
export const DRAW_OFFER_MAX_EMPTY_CELLS = 3;
/** ...or once this many turns have been played, whichever comes first. */
export const DRAW_OFFER_MIN_TURNS = 8;

/** Cell indexes (row * 3 + column) of the 8 winning lines. */
export const WIN_LINES: readonly (readonly [number, number, number])[] = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

export interface Cell {
  owner: Seat | null;
  championId: string | null;
}

export type RoundStatus = "playing" | "won" | "draw";

export interface RoundConfig {
  /** Category ids of the 3 rows and 3 columns. */
  rowIds: readonly [string, string, string];
  colIds: readonly [string, string, string];
  /** Who plays first. See `startingSeatFor`. */
  startingSeat: Seat;
  /** Time a player has per turn. Default 30 s. */
  turnMs?: number;
  /** Lets players take cells from each other, `STEALS_PER_PLAYER` times each. Default off. */
  steals?: boolean;
}

export interface RoundState {
  readonly rowIds: readonly [string, string, string];
  readonly colIds: readonly [string, string, string];
  readonly turnMs: number;
  readonly stealsEnabled: boolean;
  /** Steals left per seat. Both 0 when steals are off. */
  readonly stealsLeft: readonly [number, number];
  /** The seat that has offered a draw the opponent has not answered yet. */
  readonly drawOffer: Seat | null;
  /** `turnCount` of the last draw offer, -1 for never. */
  readonly lastDrawOfferTurn: number;
  /** `cells[row * 3 + column]`. */
  readonly cells: readonly Cell[];
  /** Whose turn it is. Stays on the last player once the round is over. */
  readonly turn: Seat;
  /** Timestamp (ms) when the current turn times out. Null once the round is over. */
  readonly deadline: number | null;
  /** Champions that claimed a cell this round. A wrong guess does not use one up. */
  readonly usedChampionIds: readonly string[];
  /**
   * Champions guessed wrong this round. They stay playable, but the examples shown after the
   * round leave them out. Missing from games saved before it was added.
   */
  readonly guessedChampionIds?: readonly string[];
  /** Number of turns played, including lost ones. */
  readonly turnCount: number;
  readonly status: RoundStatus;
  readonly winner: Seat | null;
  /** The winning line's cell indexes. */
  readonly winLine: readonly [number, number, number] | null;
}

/** Decides whether a champion belongs to a category. The server supplies it. */
export type MatchesCategory = (championId: string, categoryId: string) => boolean;

export interface Answer {
  seat: Seat;
  /** 0-8, row * 3 + column. */
  cell: number;
  championId: string;
}

export type AnswerRejection =
  | "round-over"
  | "not-your-turn"
  | "invalid-cell"
  | "cell-taken"
  /** Steals only: steals are off for this round. */
  | "steals-disabled"
  /** Steals only: the player has used all their steals. */
  | "no-steals-left"
  /** Steals only: the cell is empty or the player's own. */
  | "not-stealable";

export type TurnOutcome =
  /** The champion fits both categories: the cell is claimed. */
  | "claimed"
  /** A steal worked: the opponent's cell is now the player's. */
  | "stolen"
  /** The champion does not fit: the turn is lost. */
  | "wrong"
  /** The champion already claimed a cell this round: the turn is lost. */
  | "already-used"
  /** The deadline passed: the turn is lost. */
  | "timeout";

export type AnswerResult =
  | { ok: true; outcome: TurnOutcome; state: RoundState }
  /** `state` can differ from the input when a timed-out turn was ended first. */
  | { ok: false; reason: AnswerRejection; state: RoundState };

export function otherSeat(seat: Seat): Seat {
  return seat === 0 ? 1 : 0;
}

/**
 * First round: pass a random seat (`firstRoundSeat`). Later rounds alternate,
 * so each player starts every other round.
 */
export function startingSeatFor(roundIndex: number, firstRoundSeat: Seat): Seat {
  return roundIndex % 2 === 0 ? firstRoundSeat : otherSeat(firstRoundSeat);
}

export function startRound(config: RoundConfig, now: number): RoundState {
  const turnMs = config.turnMs ?? DEFAULT_TURN_MS;
  if (!Number.isInteger(turnMs) || turnMs <= 0) {
    throw new RangeError(`turnMs must be a positive integer, got ${turnMs}`);
  }
  const ids = [...config.rowIds, ...config.colIds];
  if (new Set(ids).size !== ids.length) {
    throw new Error("A round needs six different categories");
  }
  return {
    rowIds: config.rowIds,
    colIds: config.colIds,
    turnMs,
    stealsEnabled: config.steals ?? false,
    stealsLeft: config.steals ? [STEALS_PER_PLAYER, STEALS_PER_PLAYER] : [0, 0],
    drawOffer: null,
    lastDrawOfferTurn: -1,
    cells: Array.from({ length: CELL_COUNT }, () => ({ owner: null, championId: null })),
    turn: config.startingSeat,
    deadline: now + turnMs,
    usedChampionIds: [],
    guessedChampionIds: [],
    turnCount: 0,
    status: "playing",
    winner: null,
    winLine: null,
  };
}

/** Milliseconds left in the current turn, never below 0. Null once the round is over. */
export function timeLeft(state: RoundState, now: number): number | null {
  return state.deadline === null ? null : Math.max(0, state.deadline - now);
}

export function isTurnExpired(state: RoundState, now: number): boolean {
  return state.status === "playing" && state.deadline !== null && now >= state.deadline;
}

export function emptyCells(state: RoundState): number[] {
  const empty: number[] = [];
  state.cells.forEach((cell, index) => {
    if (cell.owner === null) empty.push(index);
  });
  return empty;
}

export function findWinLine(
  cells: readonly Cell[],
  seat: Seat,
): readonly [number, number, number] | null {
  return WIN_LINES.find((line) => line.every((index) => cells[index]?.owner === seat)) ?? null;
}

function passTurn(state: RoundState, now: number): RoundState {
  return {
    ...state,
    drawOffer: null,
    turn: otherSeat(state.turn),
    deadline: now + state.turnMs,
    turnCount: state.turnCount + 1,
  };
}

/**
 * Ends the current turn if its deadline has passed. Returns the state
 * unchanged when it has not. The server calls this from its timer.
 */
export function expireTurn(state: RoundState, now: number): RoundState {
  return isTurnExpired(state, now) ? passTurn(state, now) : state;
}

/**
 * Applies a player's answer. A turn that already timed out is lost first: an
 * answer from the player who timed out then counts as a `timeout`, and an
 * answer from the other player is handled normally on the new turn. Wrong
 * answers and reused champions always lose the turn. Actions that can't happen
 * at all (wrong seat, invalid or taken cell) are rejected and change nothing,
 * except that a timeout applied first is kept, so always store `result.state`,
 * even when `ok` is false.
 */
export function submitAnswer(
  state: RoundState,
  answer: Answer,
  now: number,
  matches: MatchesCategory,
): AnswerResult {
  return play(state, answer, now, matches, false);
}

/**
 * Tries to take an opponent's cell with a different champion that fits it and
 * has not been used this round. Costs a steal whether it works or not, and a
 * failed steal (wrong or already-used champion) also loses the turn. A stolen
 * cell can be stolen back. Timeouts and rejections behave as in `submitAnswer`.
 */
export function submitSteal(
  state: RoundState,
  answer: Answer,
  now: number,
  matches: MatchesCategory,
): AnswerResult {
  return play(state, answer, now, matches, true);
}

function play(
  state: RoundState,
  answer: Answer,
  now: number,
  matches: MatchesCategory,
  steal: boolean,
): AnswerResult {
  if (state.status !== "playing") return { ok: false, reason: "round-over", state };

  if (isTurnExpired(state, now)) {
    const expired = expireTurn(state, now);
    if (answer.seat === state.turn) return { ok: true, outcome: "timeout", state: expired };
    return play(expired, answer, now, matches, steal);
  }

  if (answer.seat !== state.turn) return { ok: false, reason: "not-your-turn", state };
  const cell = state.cells[answer.cell];
  if (!Number.isInteger(answer.cell) || !cell) return { ok: false, reason: "invalid-cell", state };

  let spent: RoundState = { ...state, drawOffer: null };
  if (steal) {
    if (!state.stealsEnabled) return { ok: false, reason: "steals-disabled", state };
    if (cell.owner !== otherSeat(answer.seat)) return { ok: false, reason: "not-stealable", state };
    if ((state.stealsLeft[answer.seat] ?? 0) <= 0) {
      return { ok: false, reason: "no-steals-left", state };
    }
    const stealsLeft: [number, number] = [state.stealsLeft[0], state.stealsLeft[1]];
    stealsLeft[answer.seat] -= 1;
    spent = { ...spent, stealsLeft };
  } else if (cell.owner !== null) {
    return { ok: false, reason: "cell-taken", state };
  }

  if (state.usedChampionIds.includes(answer.championId)) {
    return { ok: true, outcome: "already-used", state: passTurn(spent, now) };
  }

  const rowId = state.rowIds[Math.floor(answer.cell / GRID_SIZE)] as string;
  const colId = state.colIds[answer.cell % GRID_SIZE] as string;

  if (!matches(answer.championId, rowId) || !matches(answer.championId, colId)) {
    const guessed = spent.guessedChampionIds ?? [];
    const withGuess = guessed.includes(answer.championId)
      ? spent
      : { ...spent, guessedChampionIds: [...guessed, answer.championId] };
    return { ok: true, outcome: "wrong", state: passTurn(withGuess, now) };
  }

  const outcome = steal ? "stolen" : "claimed";
  const cells = state.cells.map((c, index) =>
    index === answer.cell ? { owner: answer.seat, championId: answer.championId } : c,
  );
  const next: RoundState = {
    ...spent,
    cells,
    usedChampionIds: [...state.usedChampionIds, answer.championId],
    turnCount: state.turnCount + 1,
  };

  const winLine = findWinLine(cells, answer.seat);
  if (winLine) {
    return {
      ok: true,
      outcome,
      state: { ...next, status: "won", winner: answer.seat, winLine, deadline: null },
    };
  }
  if (cells.every((c) => c.owner !== null)) {
    return { ok: true, outcome, state: { ...next, status: "draw", deadline: null } };
  }
  return {
    ok: true,
    outcome,
    state: { ...next, turn: otherSeat(state.turn), deadline: now + state.turnMs },
  };
}

export type DrawRejection =
  | "round-over"
  /** More than 3 cells are empty and fewer than 8 turns have been played. */
  | "not-available"
  /** Only the player whose turn it is can offer. */
  | "not-your-turn"
  | "offer-pending"
  /** The player already offered during this turn. */
  | "already-offered"
  | "no-offer"
  /** A player can't answer their own offer. */
  | "own-offer";

export type DrawResult =
  { ok: true; state: RoundState } | { ok: false; reason: DrawRejection; state: RoundState };

/** A draw can be offered with 3 or fewer empty cells, or after 8 turns. */
export function canOfferDraw(state: RoundState): boolean {
  return (
    state.status === "playing" &&
    (emptyCells(state).length <= DRAW_OFFER_MAX_EMPTY_CELLS ||
      state.turnCount >= DRAW_OFFER_MIN_TURNS)
  );
}

/**
 * The player whose turn it is can offer a draw when one is available, once per
 * turn. The turn timer keeps running while the offer is open, and any turn
 * that passes (answer, steal or timeout) withdraws it. A turn that timed out
 * is applied first, so store `result.state` even when `ok` is false.
 */
export function offerDraw(state: RoundState, seat: Seat, now: number): DrawResult {
  const current = expireTurn(state, now);
  if (current.status !== "playing") return { ok: false, reason: "round-over", state: current };
  if (!canOfferDraw(current)) return { ok: false, reason: "not-available", state: current };
  if (seat !== current.turn) return { ok: false, reason: "not-your-turn", state: current };
  if (current.drawOffer !== null) return { ok: false, reason: "offer-pending", state: current };
  if (current.lastDrawOfferTurn === current.turnCount) {
    return { ok: false, reason: "already-offered", state: current };
  }
  return {
    ok: true,
    state: { ...current, drawOffer: seat, lastDrawOfferTurn: current.turnCount },
  };
}

/**
 * The opponent answers an open offer. Accepting ends the round as a draw;
 * declining closes the offer and play continues. The turn timer keeps running
 * while an offer is open.
 */
export function respondToDraw(
  state: RoundState,
  seat: Seat,
  accept: boolean,
  now: number,
): DrawResult {
  const current = expireTurn(state, now);
  if (current.status !== "playing") return { ok: false, reason: "round-over", state: current };
  if (current.drawOffer === null) return { ok: false, reason: "no-offer", state: current };
  if (current.drawOffer === seat) return { ok: false, reason: "own-offer", state: current };
  if (accept) {
    return { ok: true, state: { ...current, drawOffer: null, status: "draw", deadline: null } };
  }
  return { ok: true, state: { ...current, drawOffer: null } };
}
