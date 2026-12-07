import type { Ack, ClientToServerEvents, ServerToClientEvents } from "@leaguetactoe/shared";
import { io as connect, type Socket } from "socket.io-client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp, type App } from "./app.js";
import { fail, type Handlers } from "./handlers.js";

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

let app: App;
let port: number;
const clients: Client[] = [];

async function start(handlers: Handlers = {}) {
  app = createApp(
    { port: 0, host: "127.0.0.1", corsOrigins: ["*"], trustProxy: false },
    { handlers },
  );
  port = await app.listen();
}

async function client(): Promise<Client> {
  const socket: Client = connect(`http://127.0.0.1:${port}`, { transports: ["websocket"] });
  clients.push(socket);
  await new Promise<void>((resolve, reject) => {
    socket.once("connect", resolve);
    socket.once("connect_error", reject);
  });
  return socket;
}

/** Sends an event with an arbitrary payload, as a misbehaving client could. */
const send = (socket: Client, event: string, payload: unknown) =>
  new Promise<Ack<unknown>>((resolve) => {
    (socket as unknown as Socket).emit(event, payload, resolve);
  });

beforeEach(() => start());

afterEach(async () => {
  for (const socket of clients.splice(0)) socket.disconnect();
  await app.close();
});

describe("GET /health", () => {
  it("returns ok", async () => {
    const response = await fetch(`http://127.0.0.1:${port}/health`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
  });

  it("answers 404 elsewhere", async () => {
    const response = await fetch(`http://127.0.0.1:${port}/nope`);
    expect(response.status).toBe(404);
  });
});

describe("socket connections", () => {
  it("accepts a connection", async () => {
    const socket = await client();
    expect(socket.connected).toBe(true);
  });

  it("answers an event with no handler as not implemented", async () => {
    const socket = await client();
    const response = await send(socket, "session:resume", { code: "ABCDEF", token: "x" });
    expect(response).toMatchObject({ ok: false, error: { code: "not-implemented" } });
  });
});

describe("payload validation", () => {
  it.each([
    ["lobby:create", {}],
    ["lobby:create", { playerName: "" }],
    ["lobby:create", { playerName: "x".repeat(25) }],
    ["lobby:create", { playerName: "Ana", extra: true }],
    ["lobby:create", { playerName: "Ana", settings: { format: "bo7" } }],
    ["lobby:join", { code: "abc", playerName: "Ana" }],
    [
      "lobby:settings",
      { settings: { format: "bo1", steals: false, turnSeconds: 5, families: ["lore", "kit"] } },
    ],
    [
      "lobby:settings",
      { settings: { format: "bo1", steals: false, turnSeconds: 30, families: ["lore"] } },
    ],
    [
      "lobby:settings",
      { settings: { format: "bo1", steals: false, turnSeconds: 30, families: ["lore", "lore"] } },
    ],
    ["game:answer", { cell: 9, championId: "Ahri" }],
    ["game:answer", { cell: 1.5, championId: "Ahri" }],
    ["game:answer", { cell: 0 }],
    ["game:steal", { cell: 0, championId: 5 }],
    ["game:draw-respond", { accept: "yes" }],
    ["lobby:start", { sneaky: 1 }],
    ["lobby:start", null],
    ["session:resume", { code: "ABCDEF" }],
  ])("rejects %s with %j before any handler runs", async (event, payload) => {
    let called = false;
    await app.close();
    await start(
      Object.fromEntries([[event, () => ((called = true), { ok: true })]]) as unknown as Handlers,
    );
    const socket = await client();
    const response = await send(socket, event, payload);
    expect(response).toMatchObject({ ok: false, error: { code: "invalid-payload" } });
    expect(called).toBe(false);
  });

  it("rejects an unknown event payload without crashing and keeps the connection", async () => {
    const socket = await client();
    expect(await send(socket, "lobby:join", "garbage")).toMatchObject({ ok: false });
    expect(socket.connected).toBe(true);
  });

  it("passes a valid payload to its handler and returns the handler's answer", async () => {
    await app.close();
    const seen: unknown[] = [];
    await start({
      "game:answer": (_socket, payload) => {
        seen.push(payload);
        return { ok: true };
      },
    });
    const socket = await client();
    const response = await send(socket, "game:answer", { cell: 4, championId: "Ahri" });
    expect(response).toEqual({ ok: true });
    expect(seen).toEqual([{ cell: 4, championId: "Ahri" }]);
  });

  it("trims the player name before the handler sees it", async () => {
    await app.close();
    const seen: unknown[] = [];
    await start({
      "lobby:create": (_socket, payload) => {
        seen.push(payload);
        return fail("not-implemented", "stub");
      },
    });
    const socket = await client();
    await send(socket, "lobby:create", { playerName: "  Ana  " });
    expect(seen).toEqual([{ playerName: "Ana" }]);
  });

  it("answers internal-error when a handler throws", async () => {
    await app.close();
    await start({
      "lobby:start": () => {
        throw new Error("boom");
      },
    });
    const socket = await client();
    const response = await send(socket, "lobby:start", {});
    expect(response).toMatchObject({ ok: false, error: { code: "internal-error" } });
    expect(socket.connected).toBe(true);
  });

  it("answers an event sent with an ack but no payload", async () => {
    const socket = await client();
    const response = await new Promise<Ack<unknown>>((resolve) => {
      (socket as unknown as Socket).emit("lobby:leave", resolve);
    });
    expect(response).toMatchObject({ ok: false, error: { code: "invalid-payload" } });
  });
});
