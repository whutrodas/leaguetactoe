import { loadGameData } from "@leaguetactoe/data";
import {
  type Ack,
  type ClientToServerEvents,
  type GameState,
  type JoinedData,
  type ServerToClientEvents,
} from "@leaguetactoe/shared";
import { io as connect, type Socket } from "socket.io-client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp, type App } from "../app.js";
import { indexGameData, type IndexedData } from "../game/dataset.js";
import type { Scheduler } from "../game/handlers.js";
import { WAITING_IDLE_MS } from "../lobby/store.js";
import {
  keyOf,
  LobbySaver,
  MemoryKeyValue,
  RETRY_DELAY_MS,
  STORE_TIMEOUT_MS,
  type KeyValue,
  type LobbySnapshot,
} from "./saver.js";

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

let indexed: IndexedData;
beforeAll(() => {
  indexed = indexGameData(loadGameData());
});

let time: number;
const apps: App[] = [];
const clients: Client[] = [];

/** Timers that never fire by themselves, so tests control the clock. */
const scheduler: Scheduler = { set: () => ({}), clear: () => {} };

afterEach(async () => {
  for (const socket of clients.splice(0)) socket.disconnect();
  for (const app of apps.splice(0)) await app.close().catch(() => {});
});

async function server(keyValue: KeyValue, data = indexed) {
  const app = createApp(
    { port: 0, host: "127.0.0.1", corsOrigins: ["*"], trustProxy: 0, createLimit: 20 },
    { now: () => time, scheduler, data, keyValue },
  );
  apps.push(app);
  return { app, port: await app.listen() };
}

async function client(port: number): Promise<Client> {
  const socket: Client = connect(`http://127.0.0.1:${port}`, {
    transports: ["websocket"],
    reconnection: false,
  });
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

const joined = (response: Ack<unknown>) => (response as { ok: true; data: JoinedData }).data;

/** Two players in a running game on `port`. */
async function runningGame(port: number) {
  const host = await client(port);
  const guest = await client(port);
  const hostSeat = joined(await send(host, "lobby:create", { playerName: "Ana" }));
  const guestSeat = joined(
    await send(guest, "lobby:join", { code: hostSeat.code, playerName: "Bo" }),
  );
  const state = next<GameState>(host, "game:state");
  expect(await send(host, "lobby:start", {})).toEqual({ ok: true });
  return { code: hostSeat.code, hostSeat, guestSeat, first: await state };
}

describe("saving lobbies", () => {
  it("brings a running game back after a restart, with a fresh turn clock", async () => {
    time = 1_000_000;
    const kv = new MemoryKeyValue();
    const before = await server(kv);
    const { code, hostSeat, guestSeat, first } = await runningGame(before.port);
    const game = before.app.gameFor(code);
    if (!game) throw new Error("no game");
    const mover = first.round?.turn === 0 ? 0 : 1;
    const players = [hostSeat, guestSeat];
    const answer = game.answersForCell(4)[0];
    await before.app.close(); // Writes what is pending, like a deploy's SIGTERM.

    time += 60_000; // The new server takes a minute to come up.
    const after = await server(kv);
    expect(after.app.store.size).toBe(0); // Nothing is loaded until someone comes back.

    const back = await client(after.port);
    const state = next<GameState>(back, "game:state");
    const resumed = await send(back, "session:resume", {
      code,
      token: players[mover]?.token,
    });
    expect(resumed).toMatchObject({ ok: true, data: { code, seat: mover } });
    const restored = await state;
    expect(restored.round?.rows).toEqual(first.round?.rows);
    expect(restored.round?.turn).toBe(mover);
    expect(restored.round?.deadline).toBe(time + 30_000);
    expect(after.app.store.get(code)?.players.map((p) => p.connected)).toEqual(
      mover === 0 ? [true, false] : [false, true],
    );

    // The game goes on where it stopped.
    expect(await send(back, "game:answer", { cell: 4, championId: answer })).toEqual({
      ok: true,
    });
    expect(after.app.gameFor(code)?.round.cells[4]?.owner).toBe(mover);
  });

  it("lets a friend join a waiting lobby after a restart", async () => {
    time = 1_000_000;
    const kv = new MemoryKeyValue();
    const before = await server(kv);
    const host = await client(before.port);
    const { code } = joined(await send(host, "lobby:create", { playerName: "Ana" }));
    await before.app.close();

    const after = await server(kv);
    const guest = await client(after.port);
    expect(await send(guest, "lobby:join", { code, playerName: "Bo" })).toMatchObject({
      ok: true,
      data: { seat: 1 },
    });
  });

  it("loads a lobby once when both players come back at the same time", async () => {
    time = 1_000_000;
    const kv = new MemoryKeyValue();
    const before = await server(kv);
    const { code, hostSeat, guestSeat } = await runningGame(before.port);
    await before.app.close();

    const after = await server(kv);
    const get = vi.spyOn(kv, "get");
    const [a, b] = [await client(after.port), await client(after.port)];
    const results = await Promise.all([
      send(a, "session:resume", { code, token: hostSeat.token }),
      send(b, "session:resume", { code, token: guestSeat.token }),
    ]);
    expect(results).toMatchObject([{ ok: true }, { ok: true }]);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("doesn't seat a player whose socket dropped while the lobby was loading", async () => {
    time = 1_000_000;
    const kv = new MemoryKeyValue();
    const before = await server(kv);
    const { code, hostSeat } = await runningGame(before.port);
    await before.app.close();

    const after = await server(kv);
    let release = () => {};
    const get = kv.get.bind(kv);
    vi.spyOn(kv, "get").mockImplementation(
      (key) => new Promise((resolve) => (release = () => resolve(get(key)))),
    );
    const back = await client(after.port);
    (back as unknown as Socket).emit("session:resume", { code, token: hostSeat.token }, () => {});
    await vi.waitFor(() => expect(kv.get).toHaveBeenCalled());
    back.disconnect();
    await vi.waitFor(() => expect(after.app.io.sockets.sockets.size).toBe(0));
    release();
    await vi.waitFor(() => expect(after.app.store.get(code)).toBeDefined());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(after.app.store.get(code)?.players.map((p) => p.connected)).toEqual([false, false]);
  });

  it("never gives a new lobby the code of a saved one nobody came back to yet", async () => {
    time = 1_000_000;
    const kv = new MemoryKeyValue();
    const before = await server(kv);
    const { code, hostSeat } = await runningGame(before.port);
    await before.app.close();

    const after = await server(kv);
    const newCode = after.app.store.newCode.bind(after.app.store);
    vi.spyOn(after.app.store, "newCode").mockReturnValueOnce(code).mockImplementation(newCode);
    const host = await client(after.port);
    const created = joined(await send(host, "lobby:create", { playerName: "Cy" }));
    expect(created.code).not.toBe(code);

    // The saved game is still there for its players.
    const back = await client(after.port);
    expect(await send(back, "session:resume", { code, token: hostSeat.token })).toMatchObject({
      ok: true,
      data: { code, seat: 0 },
    });
  });

  it("still creates lobbies while the store is down", async () => {
    time = 1_000_000;
    const kv = new MemoryKeyValue();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(kv, "setIfAbsent").mockRejectedValue(new Error("down"));
    const { port } = await server(kv);
    const host = await client(port);
    expect(await send(host, "lobby:create", { playerName: "Ana" })).toMatchObject({ ok: true });
    error.mockRestore();
  });

  it("forgets a lobby once it closes", async () => {
    time = 1_000_000;
    const kv = new MemoryKeyValue();
    const { app, port } = await server(kv);
    const host = await client(port);
    const { code } = joined(await send(host, "lobby:create", { playerName: "Ana" }));
    await app.flush();
    expect(kv.data.has(keyOf(code))).toBe(true);
    time += WAITING_IDLE_MS;
    app.sweep();
    await app.flush();
    expect(kv.data.has(keyOf(code))).toBe(false);
  });

  it("drops a saved game whose categories no longer exist", async () => {
    time = 1_000_000;
    const kv = new MemoryKeyValue();
    const before = await server(kv);
    const { code, hostSeat } = await runningGame(before.port);
    await before.app.close();

    const changed = indexGameData({ ...loadGameData(), categories: [] });
    const after = await server(kv, changed);
    const back = await client(after.port);
    expect(await send(back, "session:resume", { code, token: hostSeat.token })).toMatchObject({
      ok: false,
      error: { code: "lobby-not-found" },
    });
    expect(after.app.store.size).toBe(0);
  });

  it("works without a store, as before", async () => {
    time = 1_000_000;
    const app = createApp(
      { port: 0, host: "127.0.0.1", corsOrigins: ["*"], trustProxy: 0, createLimit: 20 },
      { now: () => time, scheduler, data: indexed },
    );
    apps.push(app);
    const port = await app.listen();
    const host = await client(port);
    const { code, token } = joined(await send(host, "lobby:create", { playerName: "Ana" }));
    await app.flush();
    const other = await client(port);
    expect(await send(other, "session:resume", { code: "ZZZZZZ", token })).toMatchObject({
      ok: false,
    });
    expect(app.store.get(code)).toBeDefined();
  });
});

describe("LobbySaver", () => {
  const snapshotOf = (code: string): LobbySnapshot => ({
    version: 1,
    lobby: {
      code,
      settings: {
        format: "bo1",
        steals: false,
        turnSeconds: 30,
        families: ["lore", "kit"],
      },
      players: [],
      status: "waiting",
      lastActivity: 0,
    },
    game: null,
  });

  it("writes only the latest state of a lobby that changed several times", async () => {
    const kv = new MemoryKeyValue();
    const set = vi.spyOn(kv, "set");
    let status: "waiting" | "finished" = "waiting";
    const saver = new LobbySaver(kv, {
      snapshot: (code) => ({ ...snapshotOf(code), lobby: { ...snapshotOf(code).lobby, status } }),
    });
    saver.markChanged("AAAAAA");
    status = "finished";
    saver.markChanged("AAAAAA");
    await saver.flush();
    expect(set).toHaveBeenCalledTimes(1);
    expect((await saver.load("AAAAAA"))?.lobby.status).toBe("finished");
  });

  it("keeps a change that failed to save and writes it with the next batch", async () => {
    const kv = new MemoryKeyValue();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(kv, "set").mockRejectedValueOnce(new Error("down"));
    const saver = new LobbySaver(kv, { snapshot: snapshotOf });
    saver.markChanged("AAAAAA");
    await saver.flush();
    expect(kv.data.size).toBe(0);
    expect(error).toHaveBeenCalledTimes(1);
    await saver.flush();
    expect(kv.data.has(keyOf("AAAAAA"))).toBe(true);
    error.mockRestore();
  });

  it("retries a failed write on its own when nothing else changes", async () => {
    vi.useFakeTimers();
    try {
      const kv = new MemoryKeyValue();
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      vi.spyOn(kv, "set").mockRejectedValueOnce(new Error("down"));
      const saver = new LobbySaver(kv, { snapshot: snapshotOf });
      saver.markChanged("AAAAAA");
      await vi.advanceTimersByTimeAsync(1000);
      expect(kv.data.size).toBe(0);
      await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS);
      expect(kv.data.has(keyOf("AAAAAA"))).toBe(true);
      error.mockRestore();
    } finally {
      vi.useRealTimers();
    }
  });

  it("gives up on a store that doesn't answer", async () => {
    vi.useFakeTimers();
    try {
      const kv = new MemoryKeyValue();
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      const hang = () => new Promise<never>(() => {});
      vi.spyOn(kv, "get").mockImplementation(hang);
      vi.spyOn(kv, "set").mockImplementation(hang);
      vi.spyOn(kv, "close").mockImplementation(hang);
      const saver = new LobbySaver(kv, { snapshot: snapshotOf });
      const loaded = saver.load("AAAAAA");
      saver.markChanged("AAAAAA");
      const closed = saver.close();
      await vi.advanceTimersByTimeAsync(STORE_TIMEOUT_MS * 2);
      expect(await loaded).toBeNull();
      await expect(closed).resolves.toBeUndefined();
      error.mockRestore();
    } finally {
      vi.useRealTimers();
    }
  });

  it("ignores snapshots it can't read", async () => {
    const kv = new MemoryKeyValue();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const saver = new LobbySaver(kv, { snapshot: snapshotOf });
    kv.data.set(keyOf("OLDOLD"), JSON.stringify({ ...snapshotOf("OLDOLD"), version: 0 }));
    kv.data.set(keyOf("BADBAD"), "{not json");
    expect(await saver.load("OLDOLD")).toBeNull();
    expect(await saver.load("BADBAD")).toBeNull();
    expect(await saver.load("NONONO")).toBeNull();
    error.mockRestore();
  });
});
