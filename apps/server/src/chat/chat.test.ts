import { loadGameData } from "@leaguetactoe/data";
import {
  CHAT_HISTORY_LIMIT,
  type Ack,
  type ChatEntry,
  type ClientToServerEvents,
  type GameState,
  type JoinedData,
  type ServerToClientEvents,
} from "@leaguetactoe/shared";
import { io as connect, type Socket } from "socket.io-client";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp, type App } from "../app.js";
import { indexGameData, type IndexedData } from "../game/dataset.js";
import type { Scheduler } from "../game/handlers.js";
import { MemoryKeyValue } from "../persist/saver.js";
import { CHAT_LIMIT, CHAT_WINDOW_MS } from "./chat.js";

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

let indexed: IndexedData;
beforeAll(() => {
  indexed = indexGameData(loadGameData());
});

let app: App;
let port: number;
let time: number;
let timers: { fn: () => void; cleared: boolean }[];
const clients: Client[] = [];

const scheduler: Scheduler = {
  set: (fn) => {
    const entry = {
      fn: () => {
        entry.cleared = true;
        fn();
      },
      cleared: false,
    };
    timers.push(entry);
    return entry;
  },
  clear: (handle) => {
    (handle as { cleared: boolean }).cleared = true;
  },
};

const start = async (keyValue?: MemoryKeyValue) => {
  let n = 7;
  const random = () => {
    n = (n * 48271) % 2147483647;
    return n / 2147483647;
  };
  app = createApp(
    { port: 0, host: "127.0.0.1", corsOrigins: ["*"], trustProxy: 0, createLimit: 20 },
    { now: () => time, random, scheduler, data: indexed, keyValue },
  );
  port = await app.listen();
};

beforeEach(async () => {
  time = 1_000_000;
  timers = [];
  await start();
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

function record<T>(socket: Client, event: string): T[] {
  const seen: T[] = [];
  (socket as unknown as Socket).on(event, (payload: T) => seen.push(payload));
  return seen;
}

/** Waits until `check` stops throwing, so a test can wait for events that are on their way. */
async function eventually(check: () => void) {
  let last: unknown;
  for (let i = 0; i < 200; i++) {
    try {
      return check();
    } catch (error) {
      last = error;
      await new Promise((r) => setTimeout(r, 5));
    }
  }
  throw last;
}

interface Table {
  host: Client;
  guest: Client;
  code: string;
  hostFeed: ChatEntry[];
  guestFeed: ChatEntry[];
  tokens: JoinedData[];
}

async function table(join = true): Promise<Table> {
  const host = await client();
  const guest = await client();
  const hostFeed = record<ChatEntry>(host, "chat:entry");
  const guestFeed = record<ChatEntry>(guest, "chat:entry");
  const created = (await send(host, "lobby:create", { playerName: "Ana" })) as {
    ok: true;
    data: JoinedData;
  };
  const tokens = [created.data];
  if (join) {
    const joined = (await send(guest, "lobby:join", {
      code: created.data.code,
      playerName: "Bo",
    })) as {
      ok: true;
      data: JoinedData;
    };
    tokens.push(joined.data);
  }
  return { host, guest, code: created.data.code, hostFeed, guestFeed, tokens };
}

const logTypes = (feed: ChatEntry[]) =>
  feed.flatMap((entry) => (entry.kind === "log" ? [entry.event.type] : []));

describe("sending messages", () => {
  it("shows a message to both players, with who wrote it and when", async () => {
    const t = await table();
    expect(await send(t.guest, "chat:send", { text: "  hello there " })).toEqual({ ok: true });
    await eventually(() => expect(t.hostFeed.filter((e) => e.kind === "message")).toHaveLength(1));
    const message = t.hostFeed.find((e) => e.kind === "message");
    expect(message).toMatchObject({ kind: "message", seat: 1, text: "hello there", at: time });
    expect(t.guestFeed.find((e) => e.kind === "message")).toEqual(message);
  });

  it("gives every entry a rising id", async () => {
    const t = await table();
    for (const text of ["a", "b", "c"]) await send(t.host, "chat:send", { text });
    await eventually(() => expect(t.guestFeed.length).toBeGreaterThanOrEqual(4));
    const ids = t.guestFeed.map((e) => e.id);
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("masks slurs", async () => {
    await app.close();
    app = createApp(
      { port: 0, host: "127.0.0.1", corsOrigins: ["*"], trustProxy: 0, createLimit: 20 },
      { data: indexed },
    );
    port = await app.listen();
    const t = await table();
    await send(t.host, "chat:send", { text: "you retard" });
    await eventually(() =>
      expect(t.guestFeed.find((e) => e.kind === "message")).toMatchObject({ text: "you ******" }),
    );
  });

  it("refuses links and says why", async () => {
    const t = await table();
    for (const text of ["https://example.com", "see example.com", "www.example"]) {
      expect(await send(t.host, "chat:send", { text }), text).toMatchObject({
        ok: false,
        error: { code: "illegal-action", reason: "chat-links" },
      });
    }
    expect(t.guestFeed.filter((e) => e.kind === "message")).toEqual([]);
  });

  it("refuses an empty or too long message", async () => {
    const t = await table();
    for (const text of ["", "   ", "x".repeat(201)]) {
      expect(await send(t.host, "chat:send", { text })).toMatchObject({
        ok: false,
        error: { code: "invalid-payload" },
      });
    }
    // Invisible characters pass the length check but leave nothing to send.
    expect(await send(t.host, "chat:send", { text: "\u200b\u200b" })).toMatchObject({
      ok: false,
      error: { code: "invalid-payload" },
    });
  });

  it("limits how fast one player can write, per player", async () => {
    const t = await table();
    for (let i = 0; i < CHAT_LIMIT; i++) {
      expect(await send(t.host, "chat:send", { text: `m${i}` })).toEqual({ ok: true });
    }
    expect(await send(t.host, "chat:send", { text: "too much" })).toMatchObject({
      ok: false,
      error: { code: "rate-limited" },
    });
    // The other player's limit is their own.
    expect(await send(t.guest, "chat:send", { text: "hi" })).toEqual({ ok: true });
    // Time passes: the host can write again.
    time += CHAT_WINDOW_MS + 1;
    expect(await send(t.host, "chat:send", { text: "back" })).toEqual({ ok: true });
  });

  it("refuses someone who is not in a lobby", async () => {
    const stranger = await client();
    expect(await send(stranger, "chat:send", { text: "hi" })).toMatchObject({
      ok: false,
      error: { code: "not-in-lobby" },
    });
  });

  it("works while waiting for the second player", async () => {
    const t = await table(false);
    expect(await send(t.host, "chat:send", { text: "anyone?" })).toEqual({ ok: true });
    await eventually(() => expect(t.hostFeed.some((e) => e.kind === "message")).toBe(true));
  });

  it("keeps only the newest entries", async () => {
    const t = await table();
    for (let i = 0; i < CHAT_HISTORY_LIMIT + 20; i++) {
      time += CHAT_WINDOW_MS + 1; // never rate limited
      await send(t.host, "chat:send", { text: `m${i}` });
    }
    const late = await client();
    const history = record<{ entries: ChatEntry[] }>(late, "chat:history");
    await send(late, "session:resume", { code: t.code, token: t.tokens[0]!.token });
    await eventually(() => expect(history).toHaveLength(1));
    const entries = history[0]!.entries;
    expect(entries).toHaveLength(CHAT_HISTORY_LIMIT);
    expect(entries.at(-1)).toMatchObject({ text: `m${CHAT_HISTORY_LIMIT + 19}` });
  });
});

describe("history", () => {
  it("is sent to a player who joins later", async () => {
    const t = await table(false);
    await send(t.host, "chat:send", { text: "waiting for you" });
    const guest = await client();
    const history = record<{ entries: ChatEntry[] }>(guest, "chat:history");
    await send(guest, "lobby:join", { code: t.code, playerName: "Bo" });
    await eventually(() => expect(history).toHaveLength(1));
    expect(history[0]!.entries.map((e) => e.kind)).toEqual(["message", "log"]);
    expect(history[0]!.entries[1]).toMatchObject({
      event: { type: "presence", change: "joined", seat: 1 },
    });
  });

  it("is sent again when a player comes back, with who was away", async () => {
    const t = await table();
    await send(t.host, "chat:send", { text: "before" });
    t.guest.disconnect();
    await eventually(() =>
      expect(
        t.hostFeed.some(
          (e) => e.kind === "log" && e.event.type === "presence" && e.event.change === "away",
        ),
      ).toBe(true),
    );

    const back = await client();
    const history = record<{ entries: ChatEntry[] }>(back, "chat:history");
    const resumed = await send(back, "session:resume", { code: t.code, token: t.tokens[1]!.token });
    expect(resumed.ok).toBe(true);
    await eventually(() => expect(history).toHaveLength(1));
    const entries = history[0]!.entries;
    expect(
      entries.map((e) =>
        e.kind === "message" ? e.text : e.event.type === "presence" ? e.event.change : "?",
      ),
    ).toEqual(["joined", "before", "away", "back"]);
  });

  it("does not call a refresh 'away' when the old connection had not dropped yet", async () => {
    const t = await table();
    const again = await client();
    await send(again, "session:resume", { code: t.code, token: t.tokens[1]!.token });
    await new Promise((r) => setTimeout(r, 50));
    const changes = t.hostFeed.flatMap((e) =>
      e.kind === "log" && e.event.type === "presence" ? [e.event.change] : [],
    );
    expect(changes).not.toContain("back");
  });

  it("survives a restart when the lobby is saved", async () => {
    await app.close();
    const store = new MemoryKeyValue();
    await start(store);
    const t = await table();
    await send(t.host, "chat:send", { text: "remember me" });
    await app.close();
    // Let the saver write, then boot a fresh server on the same storage.
    await start(store);

    const host = await client();
    const history = record<{ entries: ChatEntry[] }>(host, "chat:history");
    expect(
      await send(host, "session:resume", { code: t.code, token: t.tokens[0]!.token }),
    ).toMatchObject({ ok: true });
    await eventually(() => expect(history).toHaveLength(1));
    expect(history[0]!.entries.some((e) => e.kind === "message" && e.text === "remember me")).toBe(
      true,
    );
    // New entries carry on from the saved ids.
    const entry = new Promise<ChatEntry>((resolve) =>
      (host as unknown as Socket).once("chat:entry", resolve),
    );
    await send(host, "chat:send", { text: "next" });
    expect((await entry).id).toBe(Math.max(...history[0]!.entries.map((e) => e.id)) + 1);
  });
});

describe("the game log", () => {
  /** Starts a Bo1 and returns what both players see in the feed. */
  async function game() {
    const t = await table();
    await send(t.host, "lobby:settings", {
      settings: {
        format: "bo1",
        steals: false,
        turnSeconds: 30,
        families: ["attributes", "lore", "cosmetics", "pro-play", "kit"],
      },
    });
    const states = record<GameState>(t.host, "game:state");
    expect(await send(t.host, "lobby:start", {})).toEqual({ ok: true });
    await eventually(() => expect(states.length).toBeGreaterThan(0));
    const mark = t.hostFeed.length;
    return { ...t, states, mark };
  }

  const wrongFor = (code: string, cell: number, used: string[]) => {
    const answers = new Set(app.gameFor(code)!.answersForCell(cell));
    const champion = indexed.data.champions.find((c) => !answers.has(c.id) && !used.includes(c.id));
    return champion!.id;
  };

  it("starts with the first round", async () => {
    const g = await game();
    const started = g.hostFeed.find((e) => e.kind === "log" && e.event.type === "round-started");
    expect(started).toMatchObject({ event: { type: "round-started", round: 1 } });
    // Both players see the same feed.
    await eventually(() =>
      expect(g.guestFeed.map((e) => e.id)).toEqual(g.hostFeed.map((e) => e.id)),
    );
  });

  it("logs a wrong answer with its cell's categories, and a timeout", async () => {
    const g = await game();
    const game_ = app.gameFor(g.code)!;
    const turn = game_.round.turn;
    const player = turn === 0 ? g.host : g.guest;
    const wrong = wrongFor(g.code, 0, []);
    expect(await send(player, "game:answer", { cell: 0, championId: wrong })).toEqual({ ok: true });
    await eventually(() => expect(logTypes(g.hostFeed.slice(g.mark))).toContain("turn"));
    const labels = game_.cellLabels(0)!;
    expect(g.hostFeed.at(-1)).toMatchObject({
      kind: "log",
      event: {
        type: "turn",
        outcome: "wrong",
        seat: turn,
        championId: wrong,
        row: labels.row,
        col: labels.col,
      },
    });

    // The other player runs out of time.
    time += 31_000;
    timers
      .filter((t) => !t.cleared)
      .at(-1)!
      .fn();
    await eventually(() =>
      expect(g.hostFeed.at(-1)).toMatchObject({
        event: {
          type: "turn",
          outcome: "timeout",
          seat: turn === 0 ? 1 : 0,
          championId: null,
          row: null,
          col: null,
        },
      }),
    );
  });

  it("logs a won round and the series result once each", async () => {
    const g = await game();
    const game_ = app.gameFor(g.code)!;
    const winner = game_.round.turn;
    // Three different champions for the top row, found by search.
    const picks: string[] = [];
    const search = (cell: number): boolean => {
      if (cell === 3) return true;
      for (const id of game_.answersForCell(cell)) {
        if (picks.includes(id)) continue;
        picks.push(id);
        if (search(cell + 1)) return true;
        picks.pop();
      }
      return false;
    };
    expect(search(0)).toBe(true);
    const used = [...picks];
    const winnerSocket = winner === 0 ? g.host : g.guest;
    const loserSocket = winner === 0 ? g.guest : g.host;
    // The winner takes the top row; the other player misses in between.
    for (const cell of [0, 1, 2]) {
      expect(await send(winnerSocket, "game:answer", { cell, championId: picks[cell] })).toEqual({
        ok: true,
      });
      if (cell < 2) {
        const miss = wrongFor(g.code, 8, used);
        used.push(miss);
        expect(await send(loserSocket, "game:answer", { cell: 8, championId: miss })).toEqual({
          ok: true,
        });
      }
    }
    await eventually(() => expect(logTypes(g.hostFeed)).toContain("series-won"));
    const types = logTypes(g.hostFeed.slice(g.mark));
    expect(types.filter((t) => t === "round-won")).toHaveLength(1);
    expect(types.filter((t) => t === "series-won")).toHaveLength(1);
    expect(types.filter((t) => t === "turn")).toHaveLength(5);
    // The round's result comes after the move that decided it, the series result last.
    expect(types.slice(-3)).toEqual(["turn", "round-won", "series-won"]);
    expect(g.hostFeed.at(-2)).toMatchObject({
      event: { type: "round-won", seat: winner, round: 1 },
    });
    expect(g.hostFeed.at(-1)).toMatchObject({ event: { type: "series-won", seat: winner } });
  });

  it("logs draw offers and what the other player answered", async () => {
    const g = await game();
    const game_ = app.gameFor(g.code)!;
    // A draw can be offered after 8 turns: pass them with timeouts.
    for (let i = 0; i < 8; i++) {
      time += 31_000;
      timers
        .filter((t) => !t.cleared)
        .at(-1)!
        .fn();
      await eventually(() => expect(game_.round.turnCount).toBeGreaterThan(i));
    }
    const offerer = game_.round.turn;
    const [from, to] = offerer === 0 ? [g.host, g.guest] : [g.guest, g.host];
    expect(await send(from, "game:draw-offer", {})).toEqual({ ok: true });
    expect(await send(to, "game:draw-respond", { accept: false })).toEqual({ ok: true });
    await eventually(() => expect(logTypes(g.hostFeed)).toContain("draw-declined"));
    expect(
      g.hostFeed.filter((e) => e.kind === "log" && e.event.type === "draw-offered"),
    ).toHaveLength(1);
    expect(g.hostFeed.at(-1)).toMatchObject({
      event: { type: "draw-declined", seat: offerer === 0 ? 1 : 0 },
    });
  });

  it("logs a forfeit", async () => {
    const g = await game();
    expect(await send(g.guest, "game:forfeit", {})).toEqual({ ok: true });
    await eventually(() => expect(logTypes(g.hostFeed)).toContain("forfeit"));
    expect(g.hostFeed.at(-1)).toMatchObject({ event: { type: "forfeit", seat: 1 } });
    expect(logTypes(g.hostFeed)).not.toContain("series-won");
  });
});
