import { GridGenerationError } from "@leaguetactoe/data";
import type { ErrorInfo, LogEvent, RevealedCell, Seat } from "@leaguetactoe/shared";
import type { GameServer } from "../app.js";
import { fail, type GameSocket, type Handlers } from "../handlers.js";
import { roomOf, socketsIn } from "../lobby/handlers.js";
import type { LobbyStore } from "../lobby/store.js";
import type { IndexedData } from "./dataset.js";
import { Game, illegal, type GameOutcome, type GameSnapshot } from "./game.js";

/** Runs `fn` after `ms`. Replace in tests to fire timers by hand. */
export interface Scheduler {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export const realScheduler: Scheduler = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (handle) => clearTimeout(handle as NodeJS.Timeout),
};

export interface GameModuleOptions {
  now?: () => number;
  random?: () => number;
  scheduler?: Scheduler;
  /** Called after the lobby's status changed, so clients get a new `lobby:state`. */
  onLobbyChanged?: (code: string) => void;
  /** Called after any change to a game, for example to save it. */
  onChanged?: (code: string) => void;
  /** Called with each thing worth showing in the room's log: plays, timeouts, results. */
  log?: (code: string, event: LogEvent) => void;
}

interface Running {
  game: Game;
  timer?: unknown;
  /**
   * The ended round's `game:reveal` cells, kept so the round is revealed once and
   * a player who comes back sees the same examples. Null while a round is on.
   */
  reveal: RevealedCell[] | null;
  /** What the game log already has, so each thing is logged once. */
  logged: Logged;
}

interface Logged {
  /** Rounds whose end is in the log. */
  rounds: number;
  /** `roundsPlayed` when the current round's start was logged, or null. */
  started: number | null;
  /** The series result (a score win or a forfeit) is in the log. */
  ended: boolean;
}

/** A game's log state when nothing of it has been logged yet. */
const unlogged = (): Logged => ({ rounds: 0, started: null, ended: false });

/** A restored game's log state: what is on screen already counts as logged. */
const alreadyLogged = (game: Game): Logged => ({
  rounds: game.series.roundsPlayed,
  started:
    game.series.status === "playing" && game.round.status === "playing"
      ? game.series.roundsPlayed
      : null,
  ended: game.series.status === "finished",
});

/**
 * Runs the games: starts them from lobbies, applies each player's actions with
 * the engine (the server decides everything), owns the turn timers, and sends
 * every player their own view of the state.
 */
export function createGameModule(
  io: GameServer,
  store: LobbyStore,
  indexed: IndexedData,
  options: GameModuleOptions = {},
) {
  const now = options.now ?? Date.now;
  const random = options.random ?? Math.random;
  const scheduler = options.scheduler ?? realScheduler;
  const games = new Map<string, Running>();

  const socketsOf = (code: string): GameSocket[] => socketsIn(io, code);

  /** Each player gets their own `game:state`; none of it holds answer lists. */
  const broadcastState = (code: string) => {
    const running = games.get(code);
    if (!running) return;
    for (const socket of socketsOf(code)) {
      const seat = socket.data.seat;
      if (seat !== undefined) socket.emit("game:state", running.game.view(seat, now()));
    }
  };

  const reschedule = (code: string) => {
    const running = games.get(code);
    if (!running) return;
    if (running.timer !== undefined) scheduler.clear(running.timer);
    running.timer = undefined;
    const deadline = running.game.deadline;
    if (deadline === null) return;
    running.timer = scheduler.set(
      () => {
        running.timer = undefined;
        afterAction(code, running.game.tick(now()));
      },
      Math.max(0, deadline - now()),
    );
  };

  /**
   * Writes what an action changed to the room's log: the turn's result, and
   * whatever the game moved on to (a round or the series ending, the next round
   * starting). It compares the game with what was logged before, so each is
   * logged once, whatever caused it: a play, a timer, a forfeit or a player
   * who never came back.
   */
  const record = (code: string, running: Running, outcome: GameOutcome) => {
    const log = options.log;
    if (!log) return;
    const { game, logged } = running;
    const { series, round } = game;
    if (outcome.turn) {
      const { seat, cell, championId, outcome: result } = outcome.turn;
      const labels = cell === null ? null : game.cellLabels(cell);
      log(code, {
        type: "turn",
        outcome: result,
        seat,
        championId,
        row: labels?.row ?? null,
        col: labels?.col ?? null,
      });
    }
    // A rematch starts counting rounds again.
    if (series.roundsPlayed < logged.rounds) logged.rounds = series.roundsPlayed;
    if (series.status === "playing") logged.ended = false;
    if (series.roundsPlayed > logged.rounds) {
      logged.rounds = series.roundsPlayed;
      if (round.status === "won" && round.winner !== null) {
        log(code, { type: "round-won", seat: round.winner, round: series.roundsPlayed });
      } else if (round.status === "draw") {
        log(code, { type: "round-draw", round: series.roundsPlayed });
      }
    }
    if (series.status === "finished" && !logged.ended) {
      logged.ended = true;
      logged.started = null;
      if (series.endedBy === "forfeit" && series.forfeitedBy !== null) {
        log(code, { type: "forfeit", seat: series.forfeitedBy });
      } else if (series.winner !== null) {
        log(code, { type: "series-won", seat: series.winner });
      }
    }
    if (
      series.status === "playing" &&
      round.status === "playing" &&
      logged.started !== series.roundsPlayed
    ) {
      logged.started = series.roundsPlayed;
      log(code, { type: "round-started", round: series.roundsPlayed + 1 });
    }
  };

  /** Sends what happened, then the new state, then moves the timer. */
  const afterAction = (code: string, outcome: GameOutcome) => {
    const running = games.get(code);
    if (!running) return;
    record(code, running, outcome);
    if (outcome.turn) io.to(roomOf(code)).emit("game:turn-result", outcome.turn);
    if (outcome.changed) {
      broadcastState(code);
      const wasFinished = store.get(code)?.status === "finished";
      if (running.game.series.status === "playing" && wasFinished) {
        store.setStatus(code, "playing");
        options.onLobbyChanged?.(code);
      }
      if (running.game.series.status === "finished") {
        store.setStatus(code, "finished");
        options.onLobbyChanged?.(code);
      }
    }
    sendReveal(code);
    reschedule(code);
    options.onChanged?.(code);
  };

  /** Once per ended round, tells everyone an example answer for each open cell. */
  const sendReveal = (code: string) => {
    const running = games.get(code);
    if (!running) return;
    if (running.game.round.status === "playing") {
      running.reveal = null;
    } else if (running.reveal === null) {
      running.reveal = running.game.reveal(
        (candidates) => candidates[Math.floor(random() * candidates.length)] as string,
      );
      if (running.reveal) io.to(roomOf(code)).emit("game:reveal", { cells: running.reveal });
    }
  };

  const close = (code: string) => {
    const running = games.get(code);
    if (running?.timer !== undefined) scheduler.clear(running.timer);
    games.delete(code);
  };

  /** The caller's game and seat, or the error to send back. */
  const inGame = (
    socket: GameSocket,
  ): { code: string; seat: Seat; game: Game } | { error: ErrorInfo } => {
    const { code, seat } = socket.data;
    if (code === undefined || seat === undefined) {
      return { error: { code: "not-in-lobby", message: "You are not in a lobby" } };
    }
    const running = games.get(code);
    if (!running) {
      return { error: illegal("game-not-started") };
    }
    return { code, seat, game: running.game };
  };

  const act =
    (run: (game: Game, seat: Seat) => GameOutcome, onOk?: (code: string, seat: Seat) => void) =>
    (socket: GameSocket): { ok: true } | { ok: false; error: ErrorInfo } => {
      const found = inGame(socket);
      if ("error" in found) return { ok: false, error: found.error };
      // A turn whose deadline passed before its timer fired is ended first, so
      // its `timeout` result is sent before the result of this action.
      const expired = found.game.tick(now());
      if (expired.changed) afterAction(found.code, expired);
      const outcome = run(found.game, found.seat);
      // Before `afterAction`, so a draw offer is logged ahead of what it led to.
      if (outcome.ok) onOk?.(found.code, found.seat);
      afterAction(found.code, outcome);
      return outcome.ok ? { ok: true } : { ok: false, error: outcome.error };
    };

  const handlers: Handlers = {
    "lobby:start": (socket) => {
      const { code, seat } = socket.data;
      const lobby = code === undefined ? undefined : store.get(code);
      if (!lobby || code === undefined || seat === undefined) {
        return fail("not-in-lobby", "You are not in a lobby");
      }
      if (seat !== 0) return fail("not-host", "Only the host can start the game");
      if (lobby.status !== "waiting" || games.has(code)) {
        return { ok: false, error: illegal("already-started") };
      }
      if (lobby.players.length < 2) return { ok: false, error: illegal("waiting-for-opponent") };
      if (lobby.players.some((p) => !p.connected)) {
        return { ok: false, error: illegal("opponent-offline") };
      }

      let game: Game;
      try {
        game = Game.start(lobby.settings, indexed, now(), random);
      } catch (error) {
        if (error instanceof GridGenerationError) {
          return { ok: false, error: illegal("no-grid") };
        }
        throw error;
      }
      const running: Running = { game, reveal: null, logged: unlogged() };
      games.set(code, running);
      record(code, running, { ok: true, changed: true, turn: null });
      options.onChanged?.(code);
      store.setStatus(code, "playing");
      options.onLobbyChanged?.(code);
      broadcastState(code);
      reschedule(code);
      return { ok: true };
    },

    "game:answer": (socket, { cell, championId }) =>
      act((game, seat) => game.answer(seat, cell, championId, now()))(socket),
    "game:steal": (socket, { cell, championId }) =>
      act((game, seat) => game.steal(seat, cell, championId, now()))(socket),
    "game:draw-offer": (socket) =>
      act(
        (game, seat) => game.offerDraw(seat, now()),
        (code, seat) => options.log?.(code, { type: "draw-offered", seat }),
      )(socket),
    "game:forfeit": (socket) => act((game, seat) => game.forfeit(seat))(socket),
    "game:rematch": (socket) => {
      // Like `lobby:start`: a new series needs both players there. A guest who
      // left a finished lobby is gone for good, and their earlier vote must not
      // start a series against an empty seat.
      const lobby = socket.data.code === undefined ? undefined : store.get(socket.data.code);
      if (lobby && (lobby.players.length < 2 || lobby.players.some((p) => !p.connected))) {
        return { ok: false, error: illegal("opponent-away") };
      }
      return act((game, seat) => game.voteRematch(seat, now(), random))(socket);
    },
    "game:draw-respond": (socket, { accept }) =>
      act(
        (game, seat) => game.respondToDraw(seat, accept, now()),
        (code, seat) =>
          options.log?.(code, { type: accept ? "draw-accepted" : "draw-declined", seat }),
      )(socket),
  };

  return {
    handlers,
    close,
    /** For tests. */
    gameFor: (code: string) => games.get(code)?.game,
    broadcastState,
    /** Sends one player the current state, for example after they reconnect. */
    sendState: (socket: GameSocket) => {
      const { code, seat } = socket.data;
      if (code === undefined || seat === undefined) return;
      const running = games.get(code);
      if (!running) return;
      socket.emit("game:state", running.game.view(seat, now()));
      if (running.reveal) socket.emit("game:reveal", { cells: running.reveal });
    },
    /** The game as saved between restarts, or null when the lobby has none. */
    snapshot: (code: string): { game: GameSnapshot; reveal: RevealedCell[] | null } | null => {
      const running = games.get(code);
      return running ? { game: running.game.toSnapshot(), reveal: running.reveal } : null;
    },
    /**
     * Brings back a saved game and restarts its timer. Returns false when it
     * can't be rebuilt, so the caller can drop the lobby.
     */
    restore: (code: string, saved: { game: GameSnapshot; reveal: RevealedCell[] | null }) => {
      const game = Game.fromSnapshot(saved.game, indexed, now());
      if (!game) return false;
      games.set(code, { game, reveal: saved.reveal, logged: alreadyLogged(game) });
      reschedule(code);
      return true;
    },
    /** A player is gone for good (grace period over): they forfeit. */
    abandon: (code: string, seat: Seat) => {
      const running = games.get(code);
      if (running) afterAction(code, running.game.forfeit(seat));
    },
  };
}
