import type { LobbyState, Seat } from "@leaguetactoe/shared";
import { fail, type GameSocket, type Handlers } from "../handlers.js";
import type { GameServer } from "../app.js";
import { RateLimiter } from "./rate-limit.js";
import type { Lobby, LobbyStore } from "./store.js";

/** Lobbies one IP address can create in a minute. */
export const CREATE_LIMIT = 5;
export const CREATE_WINDOW_MS = 60_000;

/** Events one socket can send in 10 seconds. */
export const EVENT_LIMIT = 40;
export const EVENT_WINDOW_MS = 10_000;

export const roomOf = (code: string) => `lobby:${code}`;

/**
 * The client address behind one reverse proxy. The proxy adds the address it
 * saw to the END of `X-Forwarded-For`; anything before it was written by the
 * client and can be faked, so only the last entry is trusted. Falls back to the
 * socket's own address when the header is missing or empty.
 */
export function forwardedAddress(socket: GameSocket): string {
  const header = socket.handshake.headers["x-forwarded-for"];
  const joined = Array.isArray(header) ? header.join(",") : (header ?? "");
  const last = joined
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .at(-1);
  return last ?? socket.handshake.address;
}

export interface LobbyModuleOptions {
  now?: () => number;
  /** Reads the client's address. Replace to trust a proxy header. */
  addressOf?: (socket: GameSocket) => string;
  /** Called when a lobby closes for any reason, so its game can be dropped. */
  onClosed?: (code: string) => void;
  /** Called after a player took their seat back, so they get the game state. */
  onResumed?: (socket: GameSocket) => void;
  /** Called when a player in a running game stayed away past the grace period. */
  onAbandoned?: (code: string, seat: Seat) => void;
  /** Lobbies one address can create in a minute. Default `CREATE_LIMIT`. */
  createLimit?: number;
}

/**
 * Connects the lobby rules to sockets: lobby events, broadcasts, the
 * per-socket event limit, the per-IP creation limit and idle expiry.
 */
export function createLobbyModule(
  io: GameServer,
  store: LobbyStore,
  options: LobbyModuleOptions = {},
) {
  const now = options.now ?? Date.now;
  const addressOf = options.addressOf ?? ((socket: GameSocket) => socket.handshake.address);
  const eventLimiter = new RateLimiter(EVENT_LIMIT, EVENT_WINDOW_MS);
  const createLimiter = new RateLimiter(options.createLimit ?? CREATE_LIMIT, CREATE_WINDOW_MS);

  const broadcastState = (lobby: Lobby) => {
    io.to(roomOf(lobby.code)).emit("lobby:state", store.toState(lobby) satisfies LobbyState);
  };

  const enter = (socket: GameSocket, lobby: Lobby, seat: 0 | 1) => {
    socket.data.code = lobby.code;
    socket.data.seat = seat;
    void socket.join(roomOf(lobby.code));
  };

  const closeRoom = (code: string, reason: "idle" | "host-left") => {
    options.onClosed?.(code);
    io.to(roomOf(code)).emit("lobby:closed", { reason });
    io.in(roomOf(code)).socketsLeave(roomOf(code));
    for (const socket of io.sockets.sockets.values()) {
      if (socket.data.code === code) {
        socket.data.code = undefined;
        socket.data.seat = undefined;
      }
    }
  };

  const handlers: Handlers = {
    "lobby:create": (socket, { playerName, settings }) => {
      if (socket.data.code) return fail("illegal-action", "Leave your current lobby first");
      if (!createLimiter.allow(addressOf(socket), now())) {
        return fail("rate-limited", "You are creating lobbies too fast, wait a moment");
      }
      const created = store.create(playerName, settings);
      if (!created.ok) return created;
      enter(socket, created.lobby, 0);
      broadcastState(created.lobby);
      return {
        ok: true,
        data: { code: created.lobby.code, seat: 0, token: created.player.token },
      };
    },

    "lobby:join": (socket, { code, playerName }) => {
      if (socket.data.code) return fail("illegal-action", "Leave your current lobby first");
      const joined = store.join(code, playerName);
      if (!joined.ok) return joined;
      enter(socket, joined.lobby, joined.player.seat);
      broadcastState(joined.lobby);
      return {
        ok: true,
        data: { code, seat: joined.player.seat, token: joined.player.token },
      };
    },

    "lobby:leave": (socket) => {
      const { code, seat } = socket.data;
      if (code === undefined || seat === undefined) {
        return fail("not-in-lobby", "You are not in a lobby");
      }
      if (store.get(code)?.status === "playing") {
        // Leaving a running game counts as a forfeit, but only after the grace
        // period, so a mis-click or a refresh can be undone with `session:resume`.
        const lobby = store.setConnected(code, seat, false);
        void socket.leave(roomOf(code));
        socket.data.code = undefined;
        socket.data.seat = undefined;
        if (lobby) broadcastState(lobby);
        return { ok: true };
      }
      const left = store.leave(code, seat);
      if (!left.ok) return left;
      if (left.closed) {
        closeRoom(code, "host-left");
      } else {
        void socket.leave(roomOf(code));
        socket.data.code = undefined;
        socket.data.seat = undefined;
        broadcastState(left.lobby);
      }
      return { ok: true };
    },

    "session:resume": (socket, { code, token }) => {
      if (socket.data.code) return fail("illegal-action", "Leave your current lobby first");
      const resumed = store.resume(code, token);
      if (!resumed.ok) return resumed;
      const { lobby, player } = resumed;
      // A refresh can reach the server before it noticed the old connection
      // dropped. The new connection takes over; the old one is detached first
      // so its disconnect doesn't mark the player as away again.
      for (const other of io.sockets.sockets.values()) {
        if (other.id !== socket.id && other.data.code === code && other.data.seat === player.seat) {
          other.data.code = undefined;
          other.data.seat = undefined;
          other.disconnect(true);
        }
      }
      enter(socket, lobby, player.seat);
      broadcastState(lobby);
      options.onResumed?.(socket);
      return { ok: true, data: { code, seat: player.seat, token: player.token } };
    },

    "lobby:settings": (socket, { settings }) => {
      const { code, seat } = socket.data;
      if (code === undefined || seat === undefined) {
        return fail("not-in-lobby", "You are not in a lobby");
      }
      const updated = store.setSettings(code, seat, settings);
      if (!updated.ok) return updated;
      broadcastState(updated.lobby);
      return { ok: true };
    },
  };

  return {
    handlers,
    broadcastState,

    /** Pass as `allow` to `registerHandlers`. */
    allow: (socket: GameSocket) => eventLimiter.allow(socket.id, now()),

    /** Pass as `onEvent`: any valid event keeps the lobby alive. */
    onEvent: (socket: GameSocket) => {
      if (socket.data.code) store.touch(socket.data.code);
    },

    onDisconnect: (socket: GameSocket) => {
      eventLimiter.forget(socket.id);
      const { code, seat } = socket.data;
      if (code === undefined || seat === undefined) return;
      // The seat is kept for a grace period so a refresh or a network blip
      // doesn't cost the player their place. `sweep` ends the wait.
      const lobby = store.setConnected(code, seat, false);
      if (lobby) broadcastState(lobby);
    },

    /** Removes idle lobbies and tells their players. Run on a timer. */
    sweep: () => {
      for (const lobby of store.expireIdle()) closeRoom(lobby.code, "idle");
      for (const { lobby, player } of store.expiredGrace()) {
        if (lobby.status === "playing") {
          options.onAbandoned?.(lobby.code, player.seat);
          continue;
        }
        // Before a game and after it, a player gone for good leaves the lobby,
        // so a finished lobby doesn't keep a seat for someone who left mid-game.
        if (player.seat === 0) {
          store.leave(lobby.code, 0);
          closeRoom(lobby.code, "host-left");
        } else {
          const left = store.leave(lobby.code, 1);
          if (left.ok) broadcastState(left.lobby);
        }
      }
      eventLimiter.prune(now());
      createLimiter.prune(now());
    },
  };
}
