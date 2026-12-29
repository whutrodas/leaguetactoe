import type { LobbyState, Seat } from "@leaguetactoe/shared";
import { illegal } from "../game/game.js";
import { fail, type GameSocket, type Handlers } from "../handlers.js";
import type { GameServer } from "../app.js";
import { RateLimiter } from "./rate-limit.js";
import type { Lobby, LobbyStore } from "./store.js";

/**
 * Lobbies one IP address can create in a minute, unless `LOBBY_CREATE_LIMIT`
 * says otherwise. Schools, offices and mobile carriers put many players behind
 * one address, so this leaves room for several hosts; each socket is still held
 * to `EVENT_LIMIT`.
 */
export const CREATE_LIMIT = 20;
export const CREATE_WINDOW_MS = 60_000;

/** Events one socket can send in 10 seconds. */
export const EVENT_LIMIT = 40;
export const EVENT_WINDOW_MS = 10_000;

export const roomOf = (code: string) => `lobby:${code}`;

/** The sockets on this server that are in a lobby's room. */
export function socketsIn(io: GameServer, code: string): GameSocket[] {
  const ids = io.sockets.adapter.rooms.get(roomOf(code)) ?? new Set<string>();
  return [...ids]
    .map((id) => io.sockets.sockets.get(id))
    .filter((socket): socket is GameSocket => socket !== undefined);
}

/** The entries of a socket's `X-Forwarded-For` header, oldest first. */
export function forwardedFor(socket: GameSocket): string[] {
  const header = socket.handshake.headers["x-forwarded-for"];
  const joined = Array.isArray(header) ? header.join(",") : (header ?? "");
  return joined
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

/**
 * The client address behind `proxies` reverse proxies. Each proxy adds the
 * address it saw to the END of `X-Forwarded-For`, so the entry `proxies` from
 * the end was added by the outermost proxy; anything before it was written by
 * the client and can be faked. Falls back to the socket's own address when the
 * header has fewer entries than that.
 */
export function forwardedAddress(socket: GameSocket, proxies = 1): string {
  const entries = forwardedFor(socket);
  return entries.at(-proxies) ?? socket.handshake.address;
}

export interface LobbyModuleOptions {
  now?: () => number;
  /** Reads the client's address. Replace to trust a proxy header. */
  addressOf?: (socket: GameSocket) => string;
  /** Called when a lobby closes for any reason, so its game can be dropped. */
  onClosed?: (code: string) => void;
  /** Called after a player took their seat back, so they get the game state. */
  onResumed?: (socket: GameSocket) => void;
  /** Called after a player joined or took their seat back, so they get the chat history. */
  onEntered?: (socket: GameSocket) => void;
  /** Called when a player joins, leaves, drops off or comes back, for the room's log. */
  onPresence?: (code: string, seat: 0 | 1, change: "joined" | "left" | "away" | "back") => void;
  /** Called when a player in a running game stayed away past the grace period. */
  onAbandoned?: (code: string, seat: Seat) => void;
  /** Lobbies one address can create in a minute. Default `CREATE_LIMIT`. */
  createLimit?: number;
  /** Called after any change to a lobby, for example to save it. */
  onChanged?: (code: string) => void;
  /**
   * Brings back a lobby saved before a restart, if there is one. Called when a
   * player joins or resumes a code this server doesn't know.
   */
  load?: (code: string) => Promise<void>;
  /**
   * Claims a code for a new lobby where lobbies are saved, resolving false when
   * a saved lobby already uses it. Called before a lobby is created.
   */
  reserve?: (code: string) => Promise<boolean>;
}

/** Codes tried before giving up when each one is already reserved. */
const RESERVE_TRIES = 5;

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
    options.onChanged?.(lobby.code);
  };

  const enter = (socket: GameSocket, lobby: Lobby, seat: 0 | 1) => {
    socket.data.code = lobby.code;
    socket.data.seat = seat;
    void socket.join(roomOf(lobby.code));
  };

  const closeRoom = (code: string, reason: "idle" | "host-left") => {
    options.onClosed?.(code);
    io.to(roomOf(code)).emit("lobby:closed", { reason });
    // Only the lobby's own sockets, found through its room: looping over every
    // socket on the server froze it for seconds when thousands of lobbies closed.
    for (const socket of socketsIn(io, code)) {
      socket.data.code = undefined;
      socket.data.seat = undefined;
    }
    io.in(roomOf(code)).socketsLeave(roomOf(code));
  };

  /** Takes a player out of the lobby now. The host leaving closes it for both. */
  const removeNow = (code: string, seat: 0 | 1) => {
    if (seat === 0) {
      if (store.leave(code, 0).ok) closeRoom(code, "host-left");
      return;
    }
    const left = store.leave(code, 1);
    if (left.ok) {
      options.onPresence?.(code, 1, "left");
      broadcastState(left.lobby);
    }
  };

  /**
   * Once the series is over there is no game to come back to, so a player who is away is gone at
   * once: no grace period, and the other player sees right away that they left.
   */
  const dropAwayAfterGame = (code: string) => {
    const lobby = store.get(code);
    if (lobby?.status !== "finished") return;
    // The guest first: the host leaving closes the lobby, guest included.
    for (const player of [...lobby.players].reverse()) {
      if (!player.connected) removeNow(code, player.seat);
    }
  };

  const handlers: Handlers = {
    "lobby:create": async (socket, { playerName, settings }) => {
      if (socket.data.code) return { ok: false, error: illegal("in-another-lobby") };
      if (!createLimiter.allow(addressOf(socket), now())) {
        return fail("rate-limited", "You are creating lobbies too fast, wait a moment");
      }
      let code: string | undefined;
      if (options.reserve) {
        for (let tries = 0; tries < RESERVE_TRIES && code === undefined; tries++) {
          const candidate = store.newCode();
          if (candidate && (await options.reserve(candidate))) code = candidate;
        }
        if (code === undefined) {
          return fail("rate-limited", "Too many lobbies right now, try again shortly");
        }
        // Same as when joining: a socket that dropped meanwhile gets no lobby.
        // Its reserved code expires on its own.
        if (socket.disconnected) return { ok: false, error: illegal("disconnected") };
        if (socket.data.code) return { ok: false, error: illegal("in-another-lobby") };
      }
      const created = store.create(playerName, settings, code);
      if (!created.ok) return created;
      enter(socket, created.lobby, 0);
      broadcastState(created.lobby);
      return {
        ok: true,
        data: { code: created.lobby.code, seat: 0, token: created.player.token },
      };
    },

    "lobby:join": async (socket, { code, playerName }) => {
      if (socket.data.code) return { ok: false, error: illegal("in-another-lobby") };
      if (!store.get(code)) {
        await options.load?.(code);
        // The socket can drop while the lobby loads. Its disconnect found no
        // lobby to mark it away in, so taking the seat now would leave the
        // player counted as connected for good.
        if (socket.disconnected) return { ok: false, error: illegal("disconnected") };
      }
      if (socket.data.code) return { ok: false, error: illegal("in-another-lobby") };
      const joined = store.join(code, playerName);
      if (!joined.ok) return joined;
      enter(socket, joined.lobby, joined.player.seat);
      options.onPresence?.(code, joined.player.seat, "joined");
      options.onEntered?.(socket);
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
        if (lobby) {
          options.onPresence?.(code, seat, "away");
          broadcastState(lobby);
        }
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
        options.onPresence?.(code, seat, "left");
        broadcastState(left.lobby);
      }
      return { ok: true };
    },

    "session:resume": async (socket, { code, token }) => {
      if (socket.data.code) return { ok: false, error: illegal("in-another-lobby") };
      if (!store.get(code)) {
        await options.load?.(code);
        // The socket can drop while the lobby loads. Its disconnect found no
        // lobby to mark it away in, so taking the seat now would leave the
        // player counted as connected for good.
        if (socket.disconnected) return { ok: false, error: illegal("disconnected") };
      }
      if (socket.data.code) return { ok: false, error: illegal("in-another-lobby") };
      const resumed = store.resume(code, token);
      if (!resumed.ok) return resumed;
      const { lobby, player, wasAway } = resumed;
      // A refresh can reach the server before it noticed the old connection
      // dropped. The new connection takes over; the old one is detached first
      // so its disconnect doesn't mark the player as away again.
      for (const other of socketsIn(io, code)) {
        if (other.id !== socket.id && other.data.seat === player.seat) {
          other.data.code = undefined;
          other.data.seat = undefined;
          other.disconnect(true);
        }
      }
      enter(socket, lobby, player.seat);
      // A refresh that beat the old connection's disconnect was never "away".
      if (wasAway) options.onPresence?.(code, player.seat, "back");
      options.onEntered?.(socket);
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
    dropAwayAfterGame,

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
      // doesn't cost the player their place. `sweep` ends the wait. After the
      // series there is nothing to keep it for, so the player leaves at once.
      const lobby = store.setConnected(code, seat, false);
      if (lobby?.status === "finished") return dropAwayAfterGame(code);
      if (lobby) {
        options.onPresence?.(code, seat, "away");
        broadcastState(lobby);
      }
    },

    /** Removes idle lobbies and tells their players. Run on a timer. */
    sweep: () => {
      for (const lobby of store.expireIdle()) closeRoom(lobby.code, "idle");
      for (const { lobby, player } of store.expiredGrace()) {
        if (lobby.status === "playing") {
          options.onAbandoned?.(lobby.code, player.seat);
          continue;
        }
        // Before a game and after it, a player gone for good leaves the lobby.
        removeNow(lobby.code, player.seat);
      }
      eventLimiter.prune(now());
      createLimiter.prune(now());
    },
  };
}
