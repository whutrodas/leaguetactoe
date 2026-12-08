import { GridGenerationError } from "@leaguetactoe/data";
import type { ErrorInfo, RevealedCell, Seat } from "@leaguetactoe/shared";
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
}

interface Running {
  game: Game;
  timer?: unknown;
  /**
   * The ended round's `game:reveal` cells, kept so the round is revealed once and
   * a player who comes back sees the same examples. Null while a round is on.
   */
  reveal: RevealedCell[] | null;
}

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

  /** Sends what happened, then the new state, then moves the timer. */
  const afterAction = (code: string, outcome: GameOutcome) => {
    const running = games.get(code);
    if (!running) return;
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
    (run: (game: Game, seat: Seat) => GameOutcome) =>
    (socket: GameSocket): { ok: true } | { ok: false; error: ErrorInfo } => {
      const found = inGame(socket);
      if ("error" in found) return { ok: false, error: found.error };
      // A turn whose deadline passed before its timer fired is ended first, so
      // its `timeout` result is sent before the result of this action.
      const expired = found.game.tick(now());
      if (expired.changed) afterAction(found.code, expired);
      const outcome = run(found.game, found.seat);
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
        return fail("illegal-action", "The game has already started");
      }
      if (lobby.players.length < 2)
        return fail("illegal-action", "Wait for another player to join");
      if (lobby.players.some((p) => !p.connected)) {
        return fail("illegal-action", "Both players must be connected");
      }

      let game: Game;
      try {
        game = Game.start(lobby.settings, indexed, now(), random);
      } catch (error) {
        if (error instanceof GridGenerationError) {
          return fail(
            "illegal-action",
            "Couldn't build a grid with these settings. Turn on more category families or turn off steals.",
          );
        }
        throw error;
      }
      games.set(code, { game, reveal: null });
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
    "game:draw-offer": (socket) => act((game, seat) => game.offerDraw(seat, now()))(socket),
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
      act((game, seat) => game.respondToDraw(seat, accept, now()))(socket),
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
      games.set(code, { game, reveal: saved.reveal });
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
