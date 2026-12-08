import type { GameState, ServerToClientEvents } from "@leaguetactoe/shared";

type Payload<E extends keyof ServerToClientEvents> = Parameters<ServerToClientEvents[E]>[0];
export type TurnResult = Payload<"game:turn-result">;
export type Reveal = Payload<"game:reveal">;

export interface GameSnapshot {
  state: GameState | null;
  /** Server clock minus this device's clock (ms), measured when `state` arrived. */
  clockOffset: number;
  /** The latest turn outcome with a counter, so the same outcome twice still shows. */
  lastTurn: { id: number; result: TurnResult } | null;
  /** Example answers for the cells nobody claimed, once a round has ended. */
  reveal: Reveal | null;
}

interface Listenable {
  on(event: "game:state", fn: (state: GameState) => void): unknown;
  on(event: "game:turn-result", fn: (result: TurnResult) => void): unknown;
  on(event: "game:reveal", fn: (reveal: Reveal) => void): unknown;
  on(event: "lobby:closed", fn: () => void): unknown;
}

const EMPTY: GameSnapshot = { state: null, clockOffset: 0, lastTurn: null, reveal: null };

/** Keeps the latest game state outside React, like the lobby store. */
export class GameStore {
  private snapshot: GameSnapshot = EMPTY;
  private readonly listeners = new Set<() => void>();
  private turnId = 0;

  constructor(private readonly now: () => number = Date.now) {}

  attach(socket: Listenable): void {
    socket.on("game:state", (state) => {
      const previous = this.snapshot;
      // A new round (or a restarted series) hides the old round's reveal.
      const sameRound =
        previous.state?.series.roundsPlayed === state.series.roundsPlayed &&
        previous.state?.round?.status === state.round?.status;
      // A round that just started (next round or rematch) drops the last
      // round's final move; a round that just ended keeps it on screen.
      const newRound = !sameRound && state.round?.status === "playing";
      this.set({
        ...previous,
        state,
        clockOffset: state.serverTime - this.now(),
        lastTurn: newRound ? null : previous.lastTurn,
        reveal: state.round?.status === "playing" || !sameRound ? null : previous.reveal,
      });
    });
    socket.on("game:turn-result", (result) =>
      this.set({ ...this.snapshot, lastTurn: { id: ++this.turnId, result } }),
    );
    socket.on("game:reveal", (reveal) => this.set({ ...this.snapshot, reveal }));
    // The game ended with its lobby: the next lobby must not open on this one.
    socket.on("lobby:closed", () => this.reset());
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): GameSnapshot => this.snapshot;

  reset(): void {
    this.set(EMPTY);
  }

  private set(next: GameSnapshot): void {
    this.snapshot = next;
    for (const listener of this.listeners) listener();
  }
}

export const gameStore = new GameStore();
