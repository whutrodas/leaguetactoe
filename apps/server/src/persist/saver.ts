import type { ChatEntry, RevealedCell } from "@leaguetactoe/shared";
import type { GameSnapshot } from "../game/game.js";
import type { Lobby } from "../lobby/store.js";

/**
 * Where saved lobbies go. Redis in production (`REDIS_URL`), a plain map in
 * tests. Values are JSON strings.
 */
export interface KeyValue {
  get(key: string): Promise<string | null>;
  /** Stores `value`, dropping it after `ttlSeconds`. */
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  /** Like `set`, but only when `key` holds nothing. Resolves false when it does. */
  setIfAbsent(key: string, value: string, ttlSeconds: number): Promise<boolean>;
  del(key: string): Promise<void>;
  close(): Promise<void>;
}

/** A `KeyValue` in memory. For tests; it doesn't survive a restart. */
export class MemoryKeyValue implements KeyValue {
  readonly data = new Map<string, string>();
  get(key: string) {
    return Promise.resolve(this.data.get(key) ?? null);
  }
  set(key: string, value: string) {
    this.data.set(key, value);
    return Promise.resolve();
  }
  setIfAbsent(key: string, value: string) {
    if (this.data.has(key)) return Promise.resolve(false);
    this.data.set(key, value);
    return Promise.resolve(true);
  }
  del(key: string) {
    this.data.delete(key);
    return Promise.resolve();
  }
  close() {
    return Promise.resolve();
  }
}

/** Everything needed to bring a lobby back after a restart. */
export interface LobbySnapshot {
  version: typeof SNAPSHOT_VERSION;
  lobby: Lobby;
  game: { game: GameSnapshot; reveal: RevealedCell[] | null } | null;
  /** The room's chat and log. Missing in snapshots saved before chat existed. */
  chat?: ChatEntry[];
}

/** Bump when the saved shape changes; older snapshots are then ignored. */
export const SNAPSHOT_VERSION = 1;

/** A saved lobby is dropped after this long without a save. */
export const SNAPSHOT_TTL_SECONDS = 60 * 60;

/** Changes are written at most this often, batched per lobby. */
export const SAVE_DELAY_MS = 100;

/**
 * A store call that hasn't answered after this long counts as failed. Redis on
 * a dead connection can leave a command waiting until the socket notices, and
 * a player coming back must not wait for that, nor shutdown hang on a write.
 */
export const STORE_TIMEOUT_MS = 2000;

/** After a failed write, it is tried again this soon even if nothing changes. */
export const RETRY_DELAY_MS = 5000;

const withTimeout = <T>(promise: Promise<T>, ms: number): Promise<T> => {
  let timer: NodeJS.Timeout | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`No answer from the store after ${ms} ms`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
};

/**
 * What a code holds between `reserve` and the lobby's first save. Not a
 * snapshot, so `load` reads it as nothing.
 */
const RESERVED = JSON.stringify({ reserved: true });

export const keyOf = (code: string) => `leaguetactoe:lobby:${code}`;

export interface SaverOptions {
  /** The lobby as it is now, or undefined once it closed. */
  snapshot: (code: string) => LobbySnapshot | undefined;
}

/**
 * Saves lobbies to a `KeyValue` store so a restart or deploy doesn't end their
 * games. Changes are batched: `markChanged` notes the lobby, and a write of its
 * latest state follows shortly after, so the store always ends up with the
 * newest version. A failed or stuck write is logged and retried a few seconds
 * later; the game itself never waits for the store.
 */
export class LobbySaver {
  private readonly changed = new Set<string>();
  private timer: NodeJS.Timeout | undefined;
  private writing: Promise<void> = Promise.resolve();
  private failing = false;
  private closed = false;

  constructor(
    private readonly store: KeyValue,
    private readonly options: SaverOptions,
  ) {}

  markChanged(code: string): void {
    this.changed.add(code);
    this.schedule(SAVE_DELAY_MS);
  }

  private schedule(ms: number): void {
    if (this.closed) return;
    this.timer ??= setTimeout(() => {
      this.timer = undefined;
      void this.flush();
    }, ms);
  }

  /** Writes every pending change now. Resolves once they are stored. */
  flush(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    const codes = [...this.changed];
    this.changed.clear();
    // One batch at a time, so an older write never lands after a newer one.
    this.writing = this.writing.then(() => this.write(codes));
    return this.writing;
  }

  private async write(codes: string[]): Promise<void> {
    const results = await Promise.allSettled(
      codes.map((code) => {
        const snapshot = this.options.snapshot(code);
        return snapshot
          ? withTimeout(
              this.store.set(keyOf(code), JSON.stringify(snapshot), SNAPSHOT_TTL_SECONDS),
              STORE_TIMEOUT_MS,
            )
          : withTimeout(this.store.del(keyOf(code)), STORE_TIMEOUT_MS);
      }),
    );
    const failed = codes.filter((_, i) => results[i]?.status === "rejected");
    if (failed.length > 0) {
      if (!this.failing) {
        console.error("Saving lobbies failed; retrying shortly", results);
      }
      this.failing = true;
      for (const code of failed) this.changed.add(code);
      // Retried even if nothing else changes, so a quiet lobby is saved too.
      this.schedule(RETRY_DELAY_MS);
    } else {
      this.failing = false;
    }
  }

  /**
   * Claims a code for a new lobby, so it can't take over a saved lobby that
   * nobody has come back to since a restart (those are only loaded on demand,
   * so the server doesn't know their codes). Resolves false when the code is
   * taken. When the store can't answer it resolves true: a new lobby matters
   * more than the small chance of a clash.
   */
  async reserve(code: string): Promise<boolean> {
    try {
      return await withTimeout(
        this.store.setIfAbsent(keyOf(code), RESERVED, SNAPSHOT_TTL_SECONDS),
        STORE_TIMEOUT_MS,
      );
    } catch (error) {
      console.error(`Reserving lobby code ${code} failed; using it anyway`, error);
      return true;
    }
  }

  /** The saved lobby, or null when there is none or it can't be read. */
  async load(code: string): Promise<LobbySnapshot | null> {
    try {
      const raw = await withTimeout(this.store.get(keyOf(code)), STORE_TIMEOUT_MS);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as LobbySnapshot;
      return parsed.version === SNAPSHOT_VERSION ? parsed : null;
    } catch (error) {
      console.error(`Loading lobby ${code} failed`, error);
      return null;
    }
  }

  /** Writes what is pending and closes the store. */
  async close(): Promise<void> {
    await this.flush();
    this.closed = true;
    clearTimeout(this.timer);
    this.timer = undefined;
    await withTimeout(this.store.close(), STORE_TIMEOUT_MS).catch((error: unknown) => {
      console.error("Closing the store failed", error);
    });
  }
}
