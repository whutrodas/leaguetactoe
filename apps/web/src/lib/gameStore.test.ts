import type { GameState } from "@leaguetactoe/shared";
import { describe, expect, it } from "vitest";
import { GameStore } from "./gameStore.js";
import { secondsLeft } from "./game.js";

const view = (patch: object = {}) => ({
  seat: 0 as const,
  series: {
    format: "bo3" as const,
    wins: [0, 0] as [number, number],
    draws: 0,
    roundsPlayed: 0,
    status: "playing" as const,
    winner: null,
    endedBy: null,
    forfeitedBy: null,
  },
  round: { status: "playing" },
  rematch: [],
  nextRoundAt: null,
  serverTime: 10_000,
  ...patch,
});

function setup(now = 4_000) {
  const handlers: Record<string, (payload: never) => void> = {};
  const store = new GameStore(() => now);
  store.attach({
    on: (event: string, fn: (payload: never) => void) => (handlers[event] = fn),
  } as never);
  const send = (event: string, payload: unknown) => handlers[event]?.(payload as never);
  return { store, send };
}

describe("GameStore", () => {
  it("measures how far the server clock is ahead of this device", () => {
    const { store, send } = setup(4_000);
    send("game:state", view() as unknown as GameState);
    expect(store.getSnapshot().clockOffset).toBe(6_000);
  });

  it("keeps the reveal for the round it belongs to and drops it for the next", () => {
    const { store, send } = setup();
    const over = view({
      series: { ...view().series, roundsPlayed: 1 },
      round: { status: "won" },
    }) as unknown as GameState;
    send("game:state", over);
    send("game:reveal", { cells: [{ cell: 3, championId: "Ahri" }] });
    expect(store.getSnapshot().reveal?.cells).toHaveLength(1);

    // A later state in the same finished round, such as a rematch vote.
    send("game:state", { ...over, rematch: [1] });
    expect(store.getSnapshot().reveal).not.toBeNull();

    send(
      "game:state",
      view({ series: { ...view().series, roundsPlayed: 1 } }) as unknown as GameState,
    );
    expect(store.getSnapshot().reveal).toBeNull();
  });

  it("counts turn results so an identical one still counts as new", () => {
    const { store, send } = setup();
    const result = { seat: 1, cell: null, championId: null, outcome: "timeout" };
    send("game:turn-result", result);
    const first = store.getSnapshot().lastTurn?.id;
    send("game:turn-result", result);
    expect(store.getSnapshot().lastTurn?.id).toBe((first ?? 0) + 1);
  });

  it("drops the last move when the next round starts, not when a round ends", () => {
    const { store, send } = setup();
    send("game:state", view() as unknown as GameState);
    send("game:turn-result", { seat: 0, cell: 4, championId: "Ahri", outcome: "claimed" });
    const ended = view({ round: { status: "won" } }) as unknown as GameState;
    send("game:state", ended);
    expect(store.getSnapshot().lastTurn).not.toBeNull();
    send(
      "game:state",
      view({ series: { ...view().series, roundsPlayed: 1 } }) as unknown as GameState,
    );
    expect(store.getSnapshot().lastTurn).toBeNull();
  });

  it("forgets the game when its lobby closes", () => {
    const { store, send } = setup();
    send("game:state", view() as unknown as GameState);
    send("lobby:closed", { reason: "host-left" });
    expect(store.getSnapshot().state).toBeNull();
  });

  it("notifies subscribers and forgets everything on reset", () => {
    const { store, send } = setup();
    let calls = 0;
    store.subscribe(() => calls++);
    send("game:state", view() as unknown as GameState);
    store.reset();
    expect(calls).toBe(2);
    expect(store.getSnapshot().state).toBeNull();
  });
});

describe("secondsLeft", () => {
  it("counts down to the server's deadline using the server clock", () => {
    // Device clock reads 4 000, server clock 10 000; deadline 40 000 is 30 s away.
    expect(secondsLeft(40_000, 6_000, 4_000)).toBe(30);
    expect(secondsLeft(40_000, 6_000, 4_001)).toBe(30);
    expect(secondsLeft(40_000, 6_000, 33_999)).toBe(1);
    expect(secondsLeft(40_000, 6_000, 50_000)).toBe(0);
    expect(secondsLeft(null, 0, 0)).toBeNull();
  });
});
