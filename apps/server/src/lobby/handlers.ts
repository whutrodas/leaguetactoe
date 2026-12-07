import type { LobbyState } from "@leaguetactoe/shared";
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
  const createLimiter = new RateLimiter(CREATE_LIMIT, CREATE_WINDOW_MS);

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
      const waiting = store.get(code)?.status === "waiting";
      if (seat === 1 && waiting) {
        // Reconnecting isn't built yet, so a guest who drops before the game
        // starts would hold the seat for good. Free it, like `lobby:leave`.
        const left = store.leave(code, seat);
        if (left.ok) broadcastState(left.lobby);
        return;
      }
      const lobby = store.setConnected(code, seat, false);
      if (lobby) broadcastState(lobby);
    },

    /** Removes idle lobbies and tells their players. Run on a timer. */
    sweep: () => {
      for (const lobby of store.expireIdle()) closeRoom(lobby.code, "idle");
      eventLimiter.prune(now());
      createLimiter.prune(now());
    },
  };
}
