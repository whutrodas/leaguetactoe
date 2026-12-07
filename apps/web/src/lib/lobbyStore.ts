import type { LobbyState, ServerToClientEvents } from "@leaguetactoe/shared";
import { clearSession } from "./session.js";

/** Why the lobby went away. `gone` means the seat couldn't be taken back after a reconnect. */
export type ClosedReason = Parameters<ServerToClientEvents["lobby:closed"]>[0]["reason"] | "gone";

export interface Seated {
  code: string;
  seat: 0 | 1;
}

export interface LobbySnapshot {
  /** The lobby this browser is in, as the server last described it. */
  lobby: LobbyState | null;
  /**
   * The seat this connection holds, once the server confirmed it. The server
   * forgets it when the connection drops, so it is cleared then too.
   */
  seated: Seated | null;
  /** Which lobby went away and why, until the player moves on. */
  closed: { code: string; reason: ClosedReason } | null;
}

/** The part of a socket the store listens to. */
interface Listenable {
  on(event: "lobby:state", fn: (state: LobbyState) => void): unknown;
  on(event: "lobby:closed", fn: (payload: { reason: ClosedReason }) => void): unknown;
  on(event: "disconnect", fn: () => void): unknown;
}

const EMPTY: LobbySnapshot = { lobby: null, seated: null, closed: null };

/**
 * Keeps the latest lobby state outside React, so a screen that opens after the
 * server already announced the lobby (right after creating or joining) still
 * sees it.
 */
export class LobbyStore {
  private snapshot: LobbySnapshot = EMPTY;
  private readonly listeners = new Set<() => void>();

  attach(socket: Listenable): void {
    socket.on("lobby:state", (lobby) => this.set({ ...this.snapshot, lobby, closed: null }));
    socket.on("lobby:closed", ({ reason }) => this.close(reason));
    socket.on("disconnect", () => this.set({ ...this.snapshot, seated: null }));
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): LobbySnapshot => this.snapshot;

  /** Records the seat the server just gave this connection. */
  seat(seated: Seated): void {
    this.set({ ...this.snapshot, seated, closed: null });
  }

  /** Forgets the lobby and the saved seat, telling the player why. */
  close(reason: ClosedReason): void {
    const code = this.snapshot.lobby?.code ?? this.snapshot.seated?.code ?? "";
    clearSession();
    this.set({ lobby: null, seated: null, closed: { code, reason } });
  }

  /** Forgets the lobby, for example after leaving it. */
  reset(): void {
    this.set(EMPTY);
  }

  private set(next: LobbySnapshot): void {
    this.snapshot = next;
    for (const listener of this.listeners) listener();
  }
}

export const lobbyStore = new LobbyStore();
