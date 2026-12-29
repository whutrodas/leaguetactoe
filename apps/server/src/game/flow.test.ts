import { loadGameData } from "@leaguetactoe/data";
import {
  GameStateSchema,
  type Ack,
  type ClientToServerEvents,
  type GameState,
  type JoinedData,
  type LobbyState,
  type ServerToClientEvents,
} from "@leaguetactoe/shared";
import { io as connect, type Socket } from "socket.io-client";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp, type App } from "../app.js";
import { indexGameData, type IndexedData } from "./dataset.js";
import { LOBBY_IDLE_MS, RECONNECT_GRACE_MS } from "../lobby/store.js";
import type { Scheduler } from "./handlers.js";

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

let indexed: IndexedData;
beforeAll(() => {
  indexed = indexGameData(loadGameData());
});

let app: App;
let port: number;
let time: number;
let scheduled: { fn: () => void; ms: number; cleared: boolean }[];
const clients: Client[] = [];

const scheduler: Scheduler = {
  set: (fn, ms) => {
    // A timer that has run is as good as cleared.
    const entry = {
      fn: () => {
        entry.cleared = true;
        fn();
      },
      ms,
      cleared: false,
    };
    scheduled.push(entry);
    return entry;
  },
  clear: (handle) => {
    (handle as { cleared: boolean }).cleared = true;
  },
};

/** The timers that have not been cleared. */
const liveTimers = () => scheduled.filter((t) => !t.cleared);

beforeEach(async () => {
  time = 1_000_000;
  scheduled = [];
  let n = 7;
  const random = () => {
    n = (n * 48271) % 2147483647;
    return n / 2147483647;
  };
  app = createApp(
    { port: 0, host: "127.0.0.1", corsOrigins: ["*"], trustProxy: 0, createLimit: 20 },
    { now: () => time, random, scheduler, data: indexed },
  );
  port = await app.listen();
});

afterEach(async () => {
  for (const socket of clients.splice(0)) socket.disconnect();
  await app.close();
});

async function client(): Promise<Client> {
  const socket: Client = connect(`http://127.0.0.1:${port}`, { transports: ["websocket"] });
  clients.push(socket);
  await new Promise<void>((resolve, reject) => {
    socket.once("connect", resolve);
    socket.once("connect_error", reject);
  });
  return socket;
}

const send = (socket: Client, event: string, payload: unknown) =>
  new Promise<Ack<unknown>>((resolve) => {
    (socket as unknown as Socket).emit(event, payload, resolve);
  });

const next = <T>(socket: Client, event: string) =>
  new Promise<T>((resolve) => {
    (socket as unknown as Socket).once(event, resolve);
  });

/** Collects every payload of an event, so a test can inspect all of them. */
function record<T>(socket: Client, event: string): T[] {
  const seen: T[] = [];
  (socket as unknown as Socket).on(event, (payload: T) => seen.push(payload));
  return seen;
}

interface Table {
  host: Client;
  guest: Client;
  code: string;
  /** Every `game:state` each player received. */
  states: { host: GameState[]; guest: GameState[] };
  bySeat: (seat: 0 | 1) => Client;
}

async function table(settings?: object): Promise<Table> {
  const host = await client();
  const guest = await client();
  const created = (await send(host, "lobby:create", { playerName: "Ana", settings })) as {
    ok: true;
    data: JoinedData;
  };
  const code = created.data.code;
  await send(guest, "lobby:join", { code, playerName: "Bo" });
  return {
    host,
    guest,
    code,
    states: { host: record(host, "game:state"), guest: record(guest, "game:state") },
    bySeat: (seat) => (seat === 0 ? host : guest),
  };
}

const settingsOf = (patch: object = {}) => ({
  format: "bo1",
  steals: false,
  turnSeconds: 30,
  families: ["attributes", "lore", "cosmetics", "pro-play", "kit"],
  ...patch,
});

/** Waits until `socket` has received at least `count` states. */
const waitForStates = async (states: GameState[], count: number) => {
  for (let i = 0; i < 100 && states.length < count; i++) await new Promise((r) => setTimeout(r, 5));
  expect(states.length).toBeGreaterThanOrEqual(count);
};

async function start(t: Table) {
  expect(await send(t.host, "lobby:start", {})).toEqual({ ok: true });
  await waitForStates(t.states.host, 1);
  await waitForStates(t.states.guest, 1);
}

const wrongChampion = (cellAnswers: readonly string[]) =>
  indexed.data.champions.find((c) => !cellAnswers.includes(c.id))?.id as string;

describe("starting a game", () => {
  it("sends each player a state with their own seat and the same grid", async () => {
    const t = await table();
    await start(t);
    const [hostState] = t.states.host;
    const [guestState] = t.states.guest;
    expect(hostState?.seat).toBe(0);
    expect(guestState?.seat).toBe(1);
    expect(hostState?.round?.rows).toEqual(guestState?.round?.rows);
    expect(hostState?.round?.deadline).toBe(time + 30_000);
    expect(app.store.get(t.code)?.status).toBe("playing");
  });

  it("starts with the lobby's settings", async () => {
    const t = await table(settingsOf({ steals: true, turnSeconds: 45, format: "bo3" }));
    await start(t);
    expect(t.states.host[0]?.round?.stealsLeft).toEqual([3, 3]);
    expect(t.states.host[0]?.round?.deadline).toBe(time + 45_000);
    expect(t.states.host[0]?.series.format).toBe("bo3");
  });

  it("tells both players the lobby is now playing", async () => {
    const t = await table();
    const lobbyStates = record<LobbyState>(t.guest, "lobby:state");
    await start(t);
    await new Promise((r) => setTimeout(r, 20));
    expect(lobbyStates.at(-1)?.status).toBe("playing");
  });

  it("only lets the host start, and not alone", async () => {
    const alone = await client();
    await send(alone, "lobby:create", { playerName: "Solo" });
    expect(await send(alone, "lobby:start", {})).toMatchObject({
      ok: false,
      error: { reason: "waiting-for-opponent", message: "Wait for another player to join" },
    });

    const t = await table();
    expect(await send(t.guest, "lobby:start", {})).toMatchObject({
      ok: false,
      error: { code: "not-host" },
    });
    await start(t);
    expect(await send(t.host, "lobby:start", {})).toMatchObject({
      ok: false,
      error: { reason: "already-started", message: "The game has already started" },
    });
  });

  it("explains when the settings can't make a grid, and stays in the lobby", async () => {
    await app.close();
    const tiny = indexGameData({
      version: indexed.data.version,
      champions: indexed.data.champions.slice(0, 2),
      categories: indexed.data.categories.slice(0, 12),
    });
    app = createApp(
      { port: 0, host: "127.0.0.1", corsOrigins: ["*"], trustProxy: 0, createLimit: 20 },
      { now: () => time, scheduler, data: tiny },
    );
    port = await app.listen();
    const t = await table();
    expect(await send(t.host, "lobby:start", {})).toMatchObject({
      ok: false,
      error: { reason: "no-grid", message: expect.stringContaining("Couldn't build a grid") },
    });
    expect(app.store.get(t.code)?.status).toBe("waiting");
    expect(liveTimers()).toHaveLength(0);
  });

  it("refuses game actions before the game starts", async () => {
    const t = await table();
    expect(await send(t.host, "game:answer", { cell: 0, championId: "Ahri" })).toMatchObject({
      ok: false,
      error: { message: "The game has not started yet" },
    });
  });
});

describe("what clients receive", () => {
  it("never includes a valid-answer list in any state", async () => {
    const t = await table();
    await start(t);
    const game = app.gameFor(t.code);
    if (!game) throw new Error("no game");
    const turn = game.round.turn;
    await send(t.bySeat(turn), "game:answer", {
      cell: 4,
      championId: game.answersForCell(4)[0],
    });
    await waitForStates(t.states.host, 2);
    await waitForStates(t.states.guest, 2);
    for (const state of [...t.states.host, ...t.states.guest]) {
      expect(GameStateSchema.safeParse(state).success).toBe(true);
      const json = JSON.stringify(state);
      expect(json).not.toContain("members");
      expect(json).not.toContain("answers");
    }
    // Unclaimed cells reveal nothing: only the one claimed champion appears.
    const last = JSON.stringify(t.states.host.at(-1));
    for (let cell = 0; cell < 9; cell++) {
      if (cell === 4) continue;
      for (const id of game.answersForCell(cell)) {
        if (id === game.answersForCell(4)[0]) continue;
        expect(last).not.toContain(`"${id}"`);
      }
    }
  });

  it("serves only ids, names and icons for champions", async () => {
    const response = await fetch(`http://127.0.0.1:${port}/champions`);
    const body = (await response.json()) as {
      version: string;
      champions: Record<string, unknown>[];
    };
    expect(response.status).toBe(200);
    expect(response.headers.get("vary")).toBe("origin");
    expect(body.champions).toHaveLength(indexed.data.champions.length);
    expect(Object.keys(body.champions[0] ?? {}).sort()).toEqual(["icon", "id", "name"]);
    expect(JSON.stringify(body)).not.toContain("tags");
    expect(JSON.stringify(body)).not.toContain("region:");
  });
});

describe("playing", () => {
  it("applies an answer from the current player and tells both", async () => {
    const t = await table();
    await start(t);
    const game = app.gameFor(t.code);
    if (!game) throw new Error("no game");
    const seat = game.round.turn;
    const champion = game.answersForCell(0)[0] as string;
    const results = record(t.guest, "game:turn-result");
    time += 5000;
    expect(await send(t.bySeat(seat), "game:answer", { cell: 0, championId: champion })).toEqual({
      ok: true,
    });
    await waitForStates(t.states.guest, 2);
    expect(results).toEqual([{ seat, cell: 0, championId: champion, outcome: "claimed" }]);
    const latest = t.states.guest.at(-1);
    expect(latest?.round?.cells[0]).toEqual({ owner: seat, championId: champion });
    expect(latest?.round?.turn).toBe(seat === 0 ? 1 : 0);
    expect(latest?.round?.deadline).toBe(time + 30_000);
  });

  it("refuses a player acting out of turn without changing anything", async () => {
    const t = await table();
    await start(t);
    const game = app.gameFor(t.code);
    if (!game) throw new Error("no game");
    const other = game.round.turn === 0 ? 1 : 0;
    expect(
      await send(t.bySeat(other), "game:answer", {
        cell: 0,
        championId: game.answersForCell(0)[0],
      }),
    ).toMatchObject({ ok: false, error: { message: "It is not your turn" } });
    expect(game.round.cells[0]?.owner).toBeNull();
    expect(t.states.host).toHaveLength(1);
  });

  it("loses the turn on a wrong answer", async () => {
    const t = await table();
    await start(t);
    const game = app.gameFor(t.code);
    if (!game) throw new Error("no game");
    const seat = game.round.turn;
    const results = record(t.host, "game:turn-result");
    await send(t.bySeat(seat), "game:answer", {
      cell: 0,
      championId: wrongChampion(game.answersForCell(0)),
    });
    await waitForStates(t.states.host, 2);
    expect(results[0]).toMatchObject({ seat, outcome: "wrong" });
    expect(t.states.host.at(-1)?.round?.turn).not.toBe(seat);
  });

  it("ends a Bo1 with a win and marks the lobby finished", async () => {
    const t = await table();
    await start(t);
    const game = app.gameFor(t.code);
    if (!game) throw new Error("no game");
    const winner = game.round.turn;
    const used: string[] = [];
    for (const cell of [0, 1, 2]) {
      const champion = game.answersForCell(cell).find((id) => !used.includes(id)) as string;
      used.push(champion);
      expect(
        await send(t.bySeat(game.round.turn), "game:answer", { cell, championId: champion }),
      ).toEqual({ ok: true });
      if (cell < 2) {
        await send(t.bySeat(game.round.turn), "game:answer", {
          cell: 8,
          championId: wrongChampion(game.answersForCell(8)),
        });
      }
    }
    await waitForStates(t.states.host, 6);
    const final = t.states.host.at(-1);
    expect(final?.round).toMatchObject({ status: "won", winner, deadline: null });
    expect(final?.round?.winLine).toEqual([0, 1, 2]);
    expect(final?.series).toMatchObject({ status: "finished", winner, endedBy: "score" });
    expect(app.store.get(t.code)?.status).toBe("finished");
    expect(liveTimers()).toHaveLength(0);
  });
});

describe("turn timers", () => {
  it("passes the turn when the server's timer fires", async () => {
    const t = await table();
    await start(t);
    const game = app.gameFor(t.code);
    if (!game) throw new Error("no game");
    const seat = game.round.turn;
    const timers = liveTimers();
    expect(timers).toHaveLength(1);
    expect(timers[0]?.ms).toBe(30_000);

    const results = record(t.guest, "game:turn-result");
    time += 30_000;
    timers[0]?.fn();
    await waitForStates(t.states.guest, 2);
    expect(results).toEqual([{ seat, cell: null, championId: null, outcome: "timeout" }]);
    expect(t.states.guest.at(-1)?.round?.turn).toBe(seat === 0 ? 1 : 0);
    expect(t.states.guest.at(-1)?.round?.deadline).toBe(time + 30_000);
    expect(liveTimers()).toHaveLength(1);
  });

  it("sends the timeout first when the other player acts before the timer fires", async () => {
    const t = await table();
    await start(t);
    const game = app.gameFor(t.code);
    if (!game) throw new Error("no game");
    const late = game.round.turn;
    const other = late === 0 ? 1 : 0;
    const champion = game.answersForCell(0)[0] as string;
    const results = record(t.host, "game:turn-result");
    time += 30_000;
    expect(await send(t.bySeat(other), "game:answer", { cell: 0, championId: champion })).toEqual({
      ok: true,
    });
    await waitForStates(t.states.host, 3);
    expect(results).toEqual([
      { seat: late, cell: null, championId: null, outcome: "timeout" },
      { seat: other, cell: 0, championId: champion, outcome: "claimed" },
    ]);
  });

  it("restarts the timer after each action", async () => {
    const t = await table();
    await start(t);
    const game = app.gameFor(t.code);
    if (!game) throw new Error("no game");
    const first = liveTimers()[0];
    time += 10_000;
    await send(t.bySeat(game.round.turn), "game:answer", {
      cell: 0,
      championId: game.answersForCell(0)[0],
    });
    expect(first?.cleared).toBe(true);
    expect(liveTimers()).toHaveLength(1);
    expect(liveTimers()[0]?.ms).toBe(30_000);
  });

  it("drops the timer when the lobby closes", async () => {
    const t = await table();
    await start(t);
    expect(liveTimers()).toHaveLength(1);
    const closed = next(t.guest, "lobby:closed");
    await send(t.host, "lobby:leave", {});
    time += RECONNECT_GRACE_MS;
    app.sweep(); // The host is gone for good: they forfeit and the game ends.
    time += RECONNECT_GRACE_MS;
    app.sweep(); // Gone after the game too: the lobby closes.
    await closed;
    expect(liveTimers()).toHaveLength(0);
    expect(app.gameFor(t.code)).toBeUndefined();
  });

  it("keeps a running game when its turns time out with nobody acting", async () => {
    const t = await table(settingsOf({ turnSeconds: 120, format: "endless" }));
    await start(t);
    const closed: unknown[] = record(t.host, "lobby:closed");
    for (let turn = 0; turn < 3; turn++) {
      time += 120_000;
      liveTimers()[0]?.fn();
      app.sweep();
    }
    expect(time - 1_000_000).toBeGreaterThan(LOBBY_IDLE_MS);
    await new Promise((r) => setTimeout(r, 20));
    expect(closed).toEqual([]);
    expect(app.gameFor(t.code)?.round.turnCount).toBe(3);
  });
});

describe("steals and draw offers", () => {
  it("lets a player steal when the lobby has steals on", async () => {
    const t = await table(settingsOf({ steals: true }));
    await start(t);
    const game = app.gameFor(t.code);
    if (!game) throw new Error("no game");
    const first = game.round.turn;
    const second = first === 0 ? 1 : 0;
    const answers = game.answersForCell(4);
    await send(t.bySeat(first), "game:answer", { cell: 4, championId: answers[0] });
    expect(await send(t.bySeat(second), "game:steal", { cell: 4, championId: answers[1] })).toEqual(
      { ok: true },
    );
    await waitForStates(t.states.host, 3);
    const latest = t.states.host.at(-1)?.round;
    expect(latest?.cells[4]?.owner).toBe(second);
    expect(latest?.stealsLeft[second]).toBe(2);
  });

  it("refuses a steal when steals are off", async () => {
    const t = await table();
    await start(t);
    const game = app.gameFor(t.code);
    if (!game) throw new Error("no game");
    const first = game.round.turn;
    const answers = game.answersForCell(4);
    await send(t.bySeat(first), "game:answer", { cell: 4, championId: answers[0] });
    expect(
      await send(t.bySeat(first === 0 ? 1 : 0), "game:steal", { cell: 4, championId: answers[1] }),
    ).toMatchObject({ ok: false, error: { message: "Steals are not enabled in this lobby" } });
  });

  it("offers and accepts a draw", async () => {
    const t = await table();
    await start(t);
    const game = app.gameFor(t.code);
    if (!game) throw new Error("no game");
    for (let i = 0; i < 8; i++) {
      await send(t.bySeat(game.round.turn), "game:answer", {
        cell: 0,
        championId: wrongChampion(game.answersForCell(0)),
      });
    }
    const offerer = game.round.turn;
    const responder = offerer === 0 ? 1 : 0;
    expect(await send(t.bySeat(offerer), "game:draw-offer", {})).toEqual({ ok: true });
    expect(await send(t.bySeat(responder), "game:draw-respond", { accept: true })).toEqual({
      ok: true,
    });
    await waitForStates(t.states.host, 11);
    expect(t.states.host.at(-1)?.round?.status).toBe("draw");
  });
});

describe("reconnecting during a game", () => {
  it("sends the returning player the current state and keeps the game running", async () => {
    const t = await table();
    const token = app.store.get(t.code)?.players[1]?.token ?? "";
    await start(t);
    const away = next(t.host, "lobby:state");
    t.guest.disconnect();
    await away;
    expect(app.store.get(t.code)?.players[1]?.connected).toBe(false);

    const back = await client();
    const seen = record<GameState>(back, "game:state");
    expect(await send(back, "session:resume", { code: t.code, token })).toMatchObject({
      ok: true,
      data: { seat: 1 },
    });
    await waitForStates(seen, 1);
    expect(seen[0]?.seat).toBe(1);
    expect(seen[0]?.round?.rows).toEqual(t.states.host[0]?.round?.rows);
    expect(app.store.get(t.code)?.players[1]?.connected).toBe(true);

    // Later turns reach the new connection too.
    const game = app.gameFor(t.code);
    if (!game) throw new Error("no game");
    const turn = game.round.turn;
    await send(turn === 0 ? t.host : back, "game:answer", {
      cell: 0,
      championId: wrongChampion(game.answersForCell(0)),
    });
    await waitForStates(seen, 2);
    expect(seen.at(-1)?.round?.turn).not.toBe(turn);
  });
});

/** Fires the oldest timer that is still live. */
const fireTimer = () => liveTimers()[0]?.fn();

/** Plays one round to a win for whoever starts, with the other missing. */
async function winRound(t: Table) {
  const game = app.gameFor(t.code);
  if (!game) throw new Error("no game");
  const winner = game.round.turn;
  const used: string[] = [];
  for (const cell of [0, 1, 2]) {
    const championId = game.answersForCell(cell).find((id) => !used.includes(id)) as string;
    used.push(championId);
    await send(t.bySeat(winner), "game:answer", { cell, championId });
    if (cell < 2) {
      await send(t.bySeat(game.round.turn), "game:answer", {
        cell: 8,
        championId: wrongChampion(game.answersForCell(8)),
      });
    }
  }
  return winner;
}

describe("round end, forfeit and rematch", () => {
  it("reveals unclaimed cells once, then starts the next round of a Bo3", async () => {
    const t = await table(settingsOf({ format: "bo3" }));
    const reveals = record<{ cells: { cell: number; championId: string }[] }>(
      t.guest,
      "game:reveal",
    );
    await start(t);
    await winRound(t);
    await waitForStates(t.states.guest, 6);
    expect(reveals).toHaveLength(1);
    expect(reveals[0]?.cells.length).toBeGreaterThan(0);
    expect(t.states.guest.at(-1)?.nextRoundAt).toBe(time + 8000);

    const before = t.states.guest.length;
    time += 8000;
    fireTimer();
    await waitForStates(t.states.guest, before + 1);
    expect(t.states.guest.at(-1)?.round?.status).toBe("playing");
    expect(t.states.guest.at(-1)?.series.roundsPlayed).toBe(1);
    expect(reveals).toHaveLength(1);
  });

  it("sends a returning player the same reveal the room got", async () => {
    const t = await table(settingsOf({ format: "bo3" }));
    const token = app.store.get(t.code)?.players[1]?.token ?? "";
    const reveals = record<{ cells: { cell: number; championId: string }[] }>(
      t.host,
      "game:reveal",
    );
    await start(t);
    await winRound(t);
    await waitForStates(t.states.host, 6);
    expect(reveals).toHaveLength(1);

    const away = next(t.host, "lobby:state");
    t.guest.disconnect();
    await away;
    const back = await client();
    const again = record<{ cells: { cell: number; championId: string }[] }>(back, "game:reveal");
    expect(await send(back, "session:resume", { code: t.code, token })).toMatchObject({
      ok: true,
    });
    await new Promise((r) => setTimeout(r, 50));
    expect(again).toEqual(reveals);
  });

  it("needs both players to confirm a rematch", async () => {
    const t = await table();
    await start(t);
    await winRound(t);
    expect(await send(t.host, "game:rematch", {})).toEqual({ ok: true });
    expect(app.store.get(t.code)?.status).toBe("finished");
    expect(await send(t.guest, "game:rematch", {})).toEqual({ ok: true });
    await new Promise((r) => setTimeout(r, 50));
    const latest = t.states.host.at(-1);
    expect(latest?.series).toMatchObject({ status: "playing", roundsPlayed: 0 });
    expect(latest?.round?.status).toBe("playing");
    expect(app.store.get(t.code)?.status).toBe("playing");
    expect(liveTimers()).toHaveLength(1);
  });

  it("refuses a rematch once the opponent has left the lobby", async () => {
    const t = await table();
    await start(t);
    await winRound(t);
    expect(await send(t.guest, "game:rematch", {})).toEqual({ ok: true });
    expect(await send(t.guest, "lobby:leave", {})).toEqual({ ok: true });
    expect(await send(t.host, "game:rematch", {})).toMatchObject({
      ok: false,
      error: { code: "illegal-action" },
    });
    expect(app.gameFor(t.code)?.series.status).toBe("finished");
    expect(app.store.get(t.code)?.status).toBe("finished");
    expect(liveTimers()).toHaveLength(0);
  });

  it("ends the series when a player forfeits, and stops the timer", async () => {
    const t = await table({ ...settingsOf({ format: "bo3" }) });
    await start(t);
    expect(await send(t.guest, "game:forfeit", {})).toEqual({ ok: true });
    await waitForStates(t.states.host, 2);
    expect(t.states.host.at(-1)?.series).toMatchObject({
      status: "finished",
      winner: 0,
      endedBy: "forfeit",
      forfeitedBy: 1,
    });
    expect(liveTimers()).toHaveLength(0);
    expect(app.store.get(t.code)?.status).toBe("finished");
    expect(await send(t.host, "game:rematch", {})).toMatchObject({ ok: false });
  });

  it("counts leaving the lobby as a forfeit once the grace period is over", async () => {
    const t = await table({ ...settingsOf({ format: "bo3" }) });
    await start(t);
    expect(await send(t.guest, "lobby:leave", {})).toEqual({ ok: true });
    expect(app.store.get(t.code)?.players[1]?.connected).toBe(false);
    app.sweep();
    expect(app.gameFor(t.code)?.series.status).toBe("playing");

    time += RECONNECT_GRACE_MS;
    app.sweep();
    await waitForStates(t.states.host, 2);
    expect(t.states.host.at(-1)?.series).toMatchObject({ winner: 0, forfeitedBy: 1 });
  });

  it("closes the lobby as soon as the series ends when the host left in its last round", async () => {
    const t = await table();
    const closed = record<{ reason: string }>(t.guest, "lobby:closed");
    await start(t);
    const game = app.gameFor(t.code);
    if (!game) throw new Error("no game");
    const miss = () =>
      send(t.host, "game:answer", { cell: 8, championId: wrongChampion(game.answersForCell(8)) });
    if (game.round.turn === 0) await miss();
    const used: string[] = [];
    for (const cell of [0, 1, 2]) {
      const championId = game.answersForCell(cell).find((id) => !used.includes(id)) as string;
      used.push(championId);
      if (cell === 2) expect(await send(t.host, "lobby:leave", {})).toEqual({ ok: true });
      await send(t.guest, "game:answer", { cell, championId });
      if (cell < 2) await miss();
    }
    expect(game.series).toMatchObject({ status: "finished", endedBy: "score", winner: 1 });
    await new Promise((r) => setTimeout(r, 20));
    expect(app.store.get(t.code)).toBeUndefined();
    expect(closed).toEqual([{ reason: "host-left" }]);
  });

  it("frees the seat at once when the guest drops after the series", async () => {
    const t = await table();
    await start(t);
    await winRound(t);
    expect(app.store.get(t.code)?.status).toBe("finished");
    const hostSees = next<LobbyState>(t.host, "lobby:state");
    t.guest.disconnect();
    expect((await hostSees).players.map((p) => p.name)).toEqual(["Ana"]);
    expect(app.store.get(t.code)?.players).toHaveLength(1);
  });

  it("closes the lobby at once when the host drops after the series", async () => {
    const t = await table();
    await start(t);
    await winRound(t);
    const closed = next<{ reason: string }>(t.guest, "lobby:closed");
    t.host.disconnect();
    expect(await closed).toEqual({ reason: "host-left" });
    expect(app.store.get(t.code)).toBeUndefined();
  });

  it("lets a player who left undo it with session:resume before the grace ends", async () => {
    const t = await table({ ...settingsOf({ format: "bo3" }) });
    const token = app.store.get(t.code)?.players[1]?.token ?? "";
    await start(t);
    await send(t.guest, "lobby:leave", {});
    const back = await client();
    expect(await send(back, "session:resume", { code: t.code, token })).toMatchObject({ ok: true });
    time += RECONNECT_GRACE_MS * 2;
    app.sweep();
    expect(app.gameFor(t.code)?.series.status).toBe("playing");
  });
});
