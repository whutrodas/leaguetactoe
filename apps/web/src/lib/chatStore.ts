import { CHAT_HISTORY_LIMIT, type ChatEntry, type ChatHistory } from "@leaguetactoe/shared";
import { lobbyStore } from "./lobbyStore.js";

export interface ChatSnapshot {
  /** The room's feed, oldest first: players' messages and the server's log. */
  entries: readonly ChatEntry[];
  /** Messages from the other player that arrived while the chat was closed. */
  unread: number;
  /** Whether the other player's messages are hidden on this screen. */
  muted: boolean;
  /** Whether the chat is open, so a message that arrives is read at once. */
  open: boolean;
}

/** The part of a socket the store listens to. */
interface Listenable {
  on(event: "chat:entry", fn: (entry: ChatEntry) => void): unknown;
  on(event: "chat:history", fn: (history: ChatHistory) => void): unknown;
  on(event: "lobby:closed", fn: () => void): unknown;
}

const EMPTY: ChatSnapshot = { entries: [], unread: 0, muted: false, open: false };

/**
 * Keeps the room's feed outside React, like the lobby and game stores, so a
 * message that arrives before the chat is on screen is not lost.
 */
export class ChatStore {
  private snapshot: ChatSnapshot = EMPTY;
  private readonly listeners = new Set<() => void>();

  /** `mySeat` says which messages are mine, so only the other player's count as unread. */
  constructor(
    private readonly mySeat: () => number | null = () =>
      lobbyStore.getSnapshot().seated?.seat ?? null,
  ) {}

  attach(socket: Listenable): void {
    // The whole feed, sent when this player joined or came back: it replaces what is here.
    socket.on("chat:history", ({ entries }) =>
      this.set({ ...this.snapshot, entries: entries.slice(-CHAT_HISTORY_LIMIT), unread: 0 }),
    );
    socket.on("chat:entry", (entry) => this.add(entry));
    socket.on("lobby:closed", () => this.reset());
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): ChatSnapshot => this.snapshot;

  private add(entry: ChatEntry): void {
    const last = this.snapshot.entries.at(-1);
    // A feed already holds everything up to its newest id, e.g. after history arrived.
    if (last && entry.id <= last.id) return;
    const theirs = entry.kind === "message" && entry.seat !== this.mySeat();
    const unread = theirs && !this.snapshot.open && !this.snapshot.muted;
    this.set({
      ...this.snapshot,
      entries: [...this.snapshot.entries, entry].slice(-CHAT_HISTORY_LIMIT),
      unread: this.snapshot.unread + (unread ? 1 : 0),
    });
  }

  /** The panel tells the store whether it is open. Opening it reads everything. */
  setOpen(open: boolean): void {
    if (open === this.snapshot.open) return;
    this.set({ ...this.snapshot, open, unread: open ? 0 : this.snapshot.unread });
  }

  setMuted(muted: boolean): void {
    this.set({ ...this.snapshot, muted, unread: muted ? 0 : this.snapshot.unread });
  }

  /** Forgets the feed, for example after leaving the lobby. */
  reset(): void {
    this.set(EMPTY);
  }

  private set(next: ChatSnapshot): void {
    this.snapshot = next;
    for (const listener of this.listeners) listener();
  }
}

export const chatStore = new ChatStore();
