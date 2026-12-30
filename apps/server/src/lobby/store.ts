import { randomBytes, timingSafeEqual } from "node:crypto";
import {
  DEFAULT_LOBBY_SETTINGS,
  LobbySettingsSchema,
  type ErrorInfo,
  type LobbySettings,
  type LobbyState,
  type Seat,
} from "@leaguetactoe/shared";
import { illegal } from "../game/game.js";

/** A lobby with no activity for this long is removed. */
export const LOBBY_IDLE_MS = 2 * 60 * 1000;

/**
 * A lobby still waiting for its second player gets longer, so a friend has time
 * to open the shared link. The host leaving or dropping still closes it sooner.
 */
export const WAITING_IDLE_MS = 10 * 60 * 1000;

/**
 * A running game with a player still connected gets much longer: turn timeouts
 * keep it moving while nobody answers, so short pauses must not end it. A game
 * left open in a forgotten tab still ends after this long without any player
 * event.
 */
export const PLAYING_IDLE_MS = 30 * 60 * 1000;

/** A player who dropped has this long to come back before they count as gone. */
export const RECONNECT_GRACE_MS = 30 * 1000;

/** Letters and digits without look-alikes (no 0/O, 1/I), to make codes easy to read out. */
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 6;
const MAX_CODE_TRIES = 20;

export interface LobbyPlayer {
  seat: Seat;
  name: string;
  /** Secret that proves who a player is when they come back. Never broadcast. */
  token: string;
  connected: boolean;
  /** When the player's connection dropped. Unset while connected. */
  disconnectedAt?: number;
}

export interface Lobby {
  code: string;
  settings: LobbySettings;
  /** Index is the seat. Seat 0 created the lobby and is the host. */
  players: LobbyPlayer[];
  status: LobbyState["status"];
  lastActivity: number;
}

export type StoreResult<T> = ({ ok: true } & T) | { ok: false; error: ErrorInfo };

const fail = (code: ErrorInfo["code"], message: string): { ok: false; error: ErrorInfo } => ({
  ok: false,
  error: { code, message },
});

export interface StoreOptions {
  now?: () => number;
  /** Returns a number in [0, 1). Replace in tests for predictable codes. */
  random?: () => number;
  idleMs?: number;
  waitingIdleMs?: number;
  playingIdleMs?: number;
  graceMs?: number;
}

/** In-memory lobbies. Knows the rules; has nothing to do with sockets. */
export class LobbyStore {
  private readonly lobbies = new Map<string, Lobby>();
  private readonly now: () => number;
  private readonly random: () => number;
  private readonly idleMs: number;
  private readonly waitingIdleMs: number;
  private readonly playingIdleMs: number;
  private readonly graceMs: number;

  constructor(options: StoreOptions = {}) {
    this.now = options.now ?? Date.now;
    this.random = options.random ?? Math.random;
    this.idleMs = options.idleMs ?? LOBBY_IDLE_MS;
    this.waitingIdleMs = options.waitingIdleMs ?? WAITING_IDLE_MS;
    this.playingIdleMs = options.playingIdleMs ?? PLAYING_IDLE_MS;
    this.graceMs = options.graceMs ?? RECONNECT_GRACE_MS;
  }

  get size(): number {
    return this.lobbies.size;
  }

  get(code: string): Lobby | undefined {
    return this.lobbies.get(code);
  }

  /** A random code no lobby on this server uses, or null after a few tries. */
  newCode(): string | null {
    for (let tries = 0; tries < MAX_CODE_TRIES; tries++) {
      let code = "";
      for (let i = 0; i < CODE_LENGTH; i++) {
        code += CODE_ALPHABET[Math.floor(this.random() * CODE_ALPHABET.length)];
      }
      if (!this.lobbies.has(code)) return code;
    }
    return null;
  }

  /**
   * Opens a lobby. `code` is one picked earlier with `newCode` (and reserved
   * elsewhere); a new one is picked when it is missing or got taken meanwhile.
   */
  create(name: string, settings: LobbySettings = DEFAULT_LOBBY_SETTINGS, code?: string) {
    if (code === undefined || this.lobbies.has(code)) code = this.newCode() ?? undefined;
    if (!code) return fail("rate-limited", "Too many lobbies right now, try again shortly");
    const player: LobbyPlayer = {
      seat: 0,
      name,
      token: randomBytes(24).toString("base64url"),
      connected: true,
    };
    const lobby: Lobby = {
      code,
      settings,
      players: [player],
      status: "waiting",
      lastActivity: this.now(),
    };
    this.lobbies.set(code, lobby);
    return { ok: true, lobby, player } as const;
  }

  join(code: string, name: string): StoreResult<{ lobby: Lobby; player: LobbyPlayer }> {
    const lobby = this.lobbies.get(code);
    if (!lobby) return fail("lobby-not-found", `No lobby with code ${code}`);
    if (lobby.players.length >= 2 || lobby.status !== "waiting") {
      return fail("lobby-full", "This lobby is full");
    }
    if (lobby.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
      return { ok: false, error: illegal("name-taken") };
    }
    const player: LobbyPlayer = {
      seat: 1,
      name,
      token: randomBytes(24).toString("base64url"),
      connected: true,
    };
    lobby.players.push(player);
    lobby.lastActivity = this.now();
    return { ok: true, lobby, player };
  }

  /**
   * A player leaves. If the host leaves, the lobby closes. If the guest
   * leaves, only they go and the seat opens up again.
   */
  leave(code: string, seat: Seat): StoreResult<{ closed: boolean; lobby: Lobby }> {
    const lobby = this.lobbies.get(code);
    if (!lobby || !lobby.players[seat]) return fail("not-in-lobby", "You are not in a lobby");
    if (seat === 0) {
      this.lobbies.delete(code);
      return { ok: true, closed: true, lobby };
    }
    lobby.players.splice(seat, 1);
    lobby.lastActivity = this.now();
    return { ok: true, closed: false, lobby };
  }

  /** Only the host can change settings, and only before the game starts. */
  setSettings(code: string, seat: Seat, settings: unknown): StoreResult<{ lobby: Lobby }> {
    const lobby = this.lobbies.get(code);
    if (!lobby || !lobby.players[seat]) return fail("not-in-lobby", "You are not in a lobby");
    if (seat !== 0) return fail("not-host", "Only the host can change the settings");
    if (lobby.status !== "waiting") {
      return { ok: false, error: illegal("settings-locked") };
    }
    const parsed = LobbySettingsSchema.safeParse(settings);
    if (!parsed.success) {
      return fail("invalid-payload", parsed.error.issues[0]?.message ?? "Invalid settings");
    }
    lobby.settings = parsed.data;
    lobby.lastActivity = this.now();
    return { ok: true, lobby };
  }

  setStatus(code: string, status: LobbyState["status"]): Lobby | undefined {
    const lobby = this.lobbies.get(code);
    if (lobby) {
      lobby.status = status;
      lobby.lastActivity = this.now();
    }
    return lobby;
  }

  setConnected(code: string, seat: Seat, connected: boolean): Lobby | undefined {
    const lobby = this.lobbies.get(code);
    const player = lobby?.players[seat];
    if (!lobby || !player) return undefined;
    player.connected = connected;
    player.disconnectedAt = connected ? undefined : this.now();
    return lobby;
  }

  /**
   * Gives a player their seat back when the token matches the one they got on
   * joining. A wrong code and a wrong token look the same, so a guess reveals
   * nothing about which lobbies exist.
   */
  resume(
    code: string,
    token: string,
  ): StoreResult<{ lobby: Lobby; player: LobbyPlayer; wasAway: boolean }> {
    const lobby = this.lobbies.get(code);
    const given = Buffer.from(token);
    const player = lobby?.players.find((p) => {
      const known = Buffer.from(p.token);
      return known.length === given.length && timingSafeEqual(known, given);
    });
    if (!lobby || !player) return fail("lobby-not-found", "That session is no longer available");
    const wasAway = !player.connected;
    player.connected = true;
    player.disconnectedAt = undefined;
    lobby.lastActivity = this.now();
    return { ok: true, lobby, player, wasAway };
  }

  /**
   * Players whose connection has been gone longer than the grace period.
   * Lobbies in a game are listed too; what that means is up to the caller.
   */
  expiredGrace(): { lobby: Lobby; player: LobbyPlayer }[] {
    const now = this.now();
    const result: { lobby: Lobby; player: LobbyPlayer }[] = [];
    for (const lobby of this.lobbies.values()) {
      for (const player of lobby.players) {
        if (
          !player.connected &&
          player.disconnectedAt !== undefined &&
          now - player.disconnectedAt >= this.graceMs
        ) {
          result.push({ lobby, player });
        }
      }
    }
    return result;
  }

  /**
   * Puts back a lobby saved before a restart. Nobody is connected yet: every
   * player gets a fresh grace period to come back, and the idle timer restarts.
   * Refused when a lobby with that code already exists.
   */
  restore(lobby: Lobby): Lobby | undefined {
    if (this.lobbies.has(lobby.code)) return undefined;
    const now = this.now();
    const restored: Lobby = {
      ...lobby,
      players: lobby.players.map((p) => ({ ...p, connected: false, disconnectedAt: now })),
      lastActivity: now,
    };
    this.lobbies.set(restored.code, restored);
    return restored;
  }

  /** Marks the lobby as active, which restarts its idle timer. */
  touch(code: string): void {
    const lobby = this.lobbies.get(code);
    if (lobby) lobby.lastActivity = this.now();
  }

  /**
   * Removes every lobby idle for longer than its limit and returns them. A
   * running game with a player still connected gets `PLAYING_IDLE_MS`: turn
   * timeouts keep it moving even when nobody sends anything, and a player who
   * stays away ends it sooner through the grace period instead.
   */
  expireIdle(): Lobby[] {
    const now = this.now();
    const expired: Lobby[] = [];
    for (const lobby of this.lobbies.values()) {
      const limit =
        lobby.status === "waiting"
          ? this.waitingIdleMs
          : lobby.status === "playing" && lobby.players.some((p) => p.connected)
            ? this.playingIdleMs
            : this.idleMs;
      if (now - lobby.lastActivity >= limit) expired.push(lobby);
    }
    for (const lobby of expired) this.lobbies.delete(lobby.code);
    return expired;
  }

  /** The lobby as clients see it. Tokens are left out. */
  toState(lobby: Lobby): LobbyState {
    return {
      code: lobby.code,
      status: lobby.status,
      settings: lobby.settings,
      players: lobby.players.map((p) => ({
        seat: p.seat,
        name: p.name,
        connected: p.connected,
        host: p.seat === 0,
      })),
    };
  }
}
