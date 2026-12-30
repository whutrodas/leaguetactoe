import { CHAT_HISTORY_LIMIT, type ChatEntry, type LogEvent } from "@leaguetactoe/shared";
import type { GameServer } from "../app.js";
import { illegal } from "../game/game.js";
import { fail, type GameSocket, type Handlers } from "../handlers.js";
import { roomOf } from "../lobby/handlers.js";
import { RateLimiter } from "../lobby/rate-limit.js";
import { moderate } from "./moderation.js";

/** Messages one player can send in `CHAT_WINDOW_MS`. */
export const CHAT_LIMIT = 6;
export const CHAT_WINDOW_MS = 10_000;

export interface ChatModuleOptions {
  now?: () => number;
  /** Called after a lobby's feed changed, for example to save it. */
  onChanged?: (code: string) => void;
  /** Replaces the default list of masked words. */
  blocklist?: readonly string[];
}

type EntryBody = { kind: "message"; seat: 0 | 1; text: string } | { kind: "log"; event: LogEvent };

/**
 * Each lobby's feed: what the players write and what the server logs (plays,
 * timeouts, draw offers, results, players coming and going). The server writes
 * the log, so both players see the same one and it survives a reconnect. Only
 * the newest `CHAT_HISTORY_LIMIT` entries are kept.
 */
export function createChatModule(io: GameServer, options: ChatModuleOptions = {}) {
  const now = options.now ?? Date.now;
  const feeds = new Map<string, ChatEntry[]>();
  const nextIds = new Map<string, number>();
  const limiter = new RateLimiter(CHAT_LIMIT, CHAT_WINDOW_MS);

  const append = (code: string, body: EntryBody): ChatEntry => {
    const id = nextIds.get(code) ?? 0;
    nextIds.set(code, id + 1);
    const entry = { id, at: now(), ...body } as ChatEntry;
    const feed = feeds.get(code) ?? [];
    feed.push(entry);
    if (feed.length > CHAT_HISTORY_LIMIT) feed.splice(0, feed.length - CHAT_HISTORY_LIMIT);
    feeds.set(code, feed);
    io.to(roomOf(code)).emit("chat:entry", entry);
    options.onChanged?.(code);
    return entry;
  };

  const handlers: Handlers = {
    "chat:send": (socket, { text }) => {
      const { code, seat } = socket.data;
      if (code === undefined || seat === undefined) {
        return fail("not-in-lobby", "You are not in a lobby");
      }
      if (!limiter.allow(socket.id, now())) {
        return fail("rate-limited", "You are sending messages too fast, wait a moment");
      }
      const result = moderate(text, options.blocklist);
      if (!result.ok) {
        if (result.reason === "links") return { ok: false, error: illegal("chat-links") };
        return fail("invalid-payload", "text: Message is empty");
      }
      append(code, { kind: "message", seat, text: result.text });
      return { ok: true };
    },
  };

  return {
    handlers,

    /** Adds a server-written entry, for example a play or a player leaving. */
    log: (code: string, event: LogEvent) => void append(code, { kind: "log", event }),

    /** Sends one player the feed so far, after they joined or came back. */
    sendHistory: (socket: GameSocket) => {
      const { code } = socket.data;
      if (code === undefined) return;
      socket.emit("chat:history", { entries: feeds.get(code) ?? [] });
    },

    /** Forgets a lobby's feed when the lobby closes. */
    close: (code: string) => {
      feeds.delete(code);
      nextIds.delete(code);
    },

    /** The feed as saved between restarts. */
    snapshot: (code: string): ChatEntry[] => feeds.get(code) ?? [],

    /** Brings back a saved feed. */
    restore: (code: string, entries: readonly ChatEntry[]) => {
      feeds.set(code, entries.slice(-CHAT_HISTORY_LIMIT));
      nextIds.set(
        code,
        entries.reduce((next, entry) => Math.max(next, entry.id + 1), 0),
      );
    },

    /** Frees a disconnected socket's rate limit. */
    forget: (socket: GameSocket) => limiter.forget(socket.id),

    /** Run on a timer, like the other limiters. */
    prune: () => limiter.prune(now()),
  };
}

export type ChatModule = ReturnType<typeof createChatModule>;
