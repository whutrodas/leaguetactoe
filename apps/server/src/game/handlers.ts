import { GridGenerationError } from "@leaguetactoe/data";
import type { ErrorInfo, Seat } from "@leaguetactoe/shared";
import type { GameServer } from "../app.js";
import { fail, type GameSocket, type Handlers } from "../handlers.js";
import { roomOf } from "../lobby/handlers.js";
import type { LobbyStore } from "../lobby/store.js";
import type { IndexedData } from "./dataset.js";
import { Game, type GameOutcome } from "./game.js";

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
}

interface Running {
  game: Game;
  timer?: unknown;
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

  const socketsOf = (code: string): GameSocket[] => {
    const ids = io.sockets.adapter.rooms.get(roomOf(code)) ?? new Set<string>();
    return [...ids]
      .map((id) => io.sockets.sockets.get(id))
      .filter((socket): socket is GameSocket => socket !== undefined);
  };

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
      if (running.game.series.status === "finished") {
        store.setStatus(code, "finished");
        options.onLobbyChanged?.(code);
      }
    }
    reschedule(code);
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
      return { error: { code: "illegal-action", message: "The game has not started yet" } };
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
      games.set(code, { game });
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
      if (running) socket.emit("game:state", running.game.view(seat, now()));
    },
  };
}
