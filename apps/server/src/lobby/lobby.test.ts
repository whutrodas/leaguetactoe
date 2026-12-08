import {
  type Ack,
  type ClientToServerEvents,
  type JoinedData,
  type LobbyState,
  type ServerToClientEvents,
} from "@leaguetactoe/shared";
import { io as connect, type Socket } from "socket.io-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, type App } from "../app.js";
import type { GameSocket } from "../handlers.js";
import { CREATE_LIMIT, EVENT_LIMIT, forwardedAddress } from "./handlers.js";
import { RECONNECT_GRACE_MS, WAITING_IDLE_MS } from "./store.js";

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

let app: App;
let port: number;
let time: number;
const clients: Client[] = [];

beforeEach(async () => {
  time = 1_000_000;
  app = createApp(
    { port: 0, host: "127.0.0.1", corsOrigins: ["*"], trustProxy: 0, createLimit: CREATE_LIMIT },
    { now: () => time },
  );
  port = await app.listen();
});

afterEach(async () => {
  for (const socket of clients.splice(0)) socket.disconnect();
  await app.close();
});

async function client(headers: Record<string, string> = {}): Promise<Client> {
  const socket: Client = connect(`http://127.0.0.1:${port}`, {
    transports: ["websocket"],
    extraHeaders: headers,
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

/** Resolves with the next payload of an event. */
const next = <T>(socket: Client, event: string) =>
  new Promise<T>((resolve) => {
    (socket as unknown as Socket).once(event, resolve);
  });

async function create(socket: Client, playerName = "Ana"): Promise<JoinedData> {
  const response = await send(socket, "lobby:create", { playerName });
  if (!response.ok) throw new Error(`create failed: ${response.error.code}`);
  return (response as { ok: true; data: JoinedData }).data;
}

describe("create and join", () => {
  it("creates a lobby and returns a 6-character code and a token", async () => {
    const host = await client();
    const state = next<LobbyState>(host, "lobby:state");
    const joined = await create(host);
    expect(joined.code).toMatch(/^[A-Z0-9]{6}$/);
    expect(joined.seat).toBe(0);
    expect(joined.token.length).toBeGreaterThan(20);
    expect(await state).toMatchObject({ code: joined.code, status: "waiting" });
  });

  it("lets a second player join with a nickname and tells both", async () => {
    const host = await client();
    const { code } = await create(host);
    const guest = await client();
    const hostSees = next<LobbyState>(host, "lobby:state");
    const guestSees = next<LobbyState>(guest, "lobby:state");
    const response = await send(guest, "lobby:join", { code, playerName: "Bo" });
    expect(response).toMatchObject({ ok: true, data: { code, seat: 1 } });
    for (const state of [await hostSees, await guestSees]) {
      expect(state.players.map((p) => p.name)).toEqual(["Ana", "Bo"]);
    }
  });

  it("never sends tokens in the lobby state", async () => {
    const host = await client();
    const seen = next<LobbyState>(host, "lobby:state");
    const { token } = await create(host);
    expect(JSON.stringify(await seen)).not.toContain(token);
  });

  it("answers a missing lobby with a clear error", async () => {
    const socket = await client();
    expect(await send(socket, "lobby:join", { code: "ZZZZZZ", playerName: "Bo" })).toMatchObject({
      ok: false,
      error: { code: "lobby-not-found", message: expect.stringContaining("ZZZZZZ") },
    });
  });

  it("answers a full lobby with a clear error", async () => {
    const host = await client();
    const { code } = await create(host);
    await send(await client(), "lobby:join", { code, playerName: "Bo" });
    expect(await send(await client(), "lobby:join", { code, playerName: "Cy" })).toMatchObject({
      ok: false,
      error: { code: "lobby-full", message: "This lobby is full" },
    });
  });

  it("won't create or join while already in a lobby", async () => {
    const host = await client();
    const { code } = await create(host);
    expect(await send(host, "lobby:create", { playerName: "Ana" })).toMatchObject({
      ok: false,
      error: { code: "illegal-action", reason: "in-another-lobby" },
    });
    expect(await send(host, "lobby:join", { code, playerName: "Ana2" })).toMatchObject({
      ok: false,
      error: { code: "illegal-action", reason: "in-another-lobby" },
    });
  });
});

describe("settings", () => {
  const settings = { format: "bo3", steals: true, turnSeconds: 45, families: ["lore", "kit"] };

  it("lets the host change them and tells everyone", async () => {
    const host = await client();
    const { code } = await create(host);
    const guest = await client();
    await send(guest, "lobby:join", { code, playerName: "Bo" });
    const guestSees = next<LobbyState>(guest, "lobby:state");
    expect(await send(host, "lobby:settings", { settings })).toEqual({ ok: true });
    expect((await guestSees).settings).toEqual(settings);
  });

  it("refuses the guest", async () => {
    const host = await client();
    const { code } = await create(host);
    const guest = await client();
    await send(guest, "lobby:join", { code, playerName: "Bo" });
    expect(await send(guest, "lobby:settings", { settings })).toMatchObject({
      ok: false,
      error: { code: "not-host" },
    });
  });

  it("refuses fewer than 2 families", async () => {
    const host = await client();
    await create(host);
    expect(
      await send(host, "lobby:settings", { settings: { ...settings, families: ["lore"] } }),
    ).toMatchObject({ ok: false, error: { code: "invalid-payload" } });
  });

  it("refuses a socket that is not in a lobby", async () => {
    expect(await send(await client(), "lobby:settings", { settings })).toMatchObject({
      ok: false,
      error: { code: "not-in-lobby" },
    });
  });
});

describe("leaving and disconnecting", () => {
  it("frees the seat when the guest leaves", async () => {
    const host = await client();
    const { code } = await create(host);
    const guest = await client();
    await send(guest, "lobby:join", { code, playerName: "Bo" });
    const hostSees = next<LobbyState>(host, "lobby:state");
    expect(await send(guest, "lobby:leave", {})).toEqual({ ok: true });
    expect((await hostSees).players).toHaveLength(1);
    expect(await send(await client(), "lobby:join", { code, playerName: "Cy" })).toMatchObject({
      ok: true,
    });
  });

  it("closes the lobby when the host leaves", async () => {
    const host = await client();
    const { code } = await create(host);
    const guest = await client();
    await send(guest, "lobby:join", { code, playerName: "Bo" });
    const closed = next(guest, "lobby:closed");
    await send(host, "lobby:leave", {});
    expect(await closed).toEqual({ reason: "host-left" });
    expect(app.store.get(code)).toBeUndefined();
  });

  it("marks the host as disconnected for the guest", async () => {
    const host = await client();
    const { code } = await create(host);
    const guest = await client();
    await send(guest, "lobby:join", { code, playerName: "Bo" });
    const guestSees = next<LobbyState>(guest, "lobby:state");
    host.disconnect();
    expect((await guestSees).players[0]).toMatchObject({ name: "Ana", connected: false });
    expect(app.store.get(code)?.players).toHaveLength(2);
  });

  it("keeps a guest's seat during the grace period, then frees it", async () => {
    const host = await client();
    const { code } = await create(host);
    const guest = await client();
    await send(guest, "lobby:join", { code, playerName: "Bo" });
    const hostSees = next<LobbyState>(host, "lobby:state");
    guest.disconnect();
    expect((await hostSees).players[1]).toMatchObject({ name: "Bo", connected: false });
    time += RECONNECT_GRACE_MS - 1;
    app.sweep();
    expect(app.store.get(code)?.players).toHaveLength(2);

    time += 1;
    const freed = next<LobbyState>(host, "lobby:state");
    app.sweep();
    expect((await freed).players).toHaveLength(1);
    expect(await send(await client(), "lobby:join", { code, playerName: "Cy" })).toMatchObject({
      ok: true,
      data: { code, seat: 1 },
    });
  });

  it("closes the lobby when the host stays away past the grace period", async () => {
    const host = await client();
    const { code } = await create(host);
    const guest = await client();
    await send(guest, "lobby:join", { code, playerName: "Bo" });
    host.disconnect();
    await next(guest, "lobby:state");
    time += RECONNECT_GRACE_MS;
    const closed = next(guest, "lobby:closed");
    app.sweep();
    expect(await closed).toEqual({ reason: "host-left" });
    expect(app.store.get(code)).toBeUndefined();
  });

  it("answers not-in-lobby when leaving without a lobby", async () => {
    expect(await send(await client(), "lobby:leave", {})).toMatchObject({
      ok: false,
      error: { code: "not-in-lobby" },
    });
  });
});

describe("idle expiry", () => {
  it("removes a waiting lobby after 10 minutes and tells its players", async () => {
    const host = await client();
    const { code } = await create(host);
    const closed = next(host, "lobby:closed");
    time += WAITING_IDLE_MS;
    app.sweep();
    expect(await closed).toEqual({ reason: "idle" });
    expect(app.store.get(code)).toBeUndefined();
    expect(await send(await client(), "lobby:join", { code, playerName: "Bo" })).toMatchObject({
      ok: false,
      error: { code: "lobby-not-found" },
    });
  });

  it("keeps a lobby that players are still using", async () => {
    const host = await client();
    const { code } = await create(host);
    time += WAITING_IDLE_MS - 1000;
    await send(host, "lobby:settings", {
      settings: { format: "bo1", steals: false, turnSeconds: 30, families: ["lore", "kit"] },
    });
    time += WAITING_IDLE_MS - 1000;
    app.sweep();
    expect(app.store.get(code)).toBeDefined();
  });

  it("only unseats the closed lobby's players", async () => {
    const quiet = await client();
    const { code: quietCode } = await create(quiet, "Ana");
    time += WAITING_IDLE_MS - 1000;
    const busy = await client();
    const { code: busyCode } = await create(busy, "Bo");
    const guest = await client();
    await send(guest, "lobby:join", { code: busyCode, playerName: "Cy" });
    time += 1000;
    app.sweep();
    expect(app.store.get(quietCode)).toBeUndefined();
    expect(app.store.get(busyCode)?.players).toHaveLength(2);
    // Still seated: leaving works instead of answering not-in-lobby.
    expect(await send(guest, "lobby:leave", {})).toEqual({ ok: true });
    expect(await send(quiet, "lobby:leave", {})).toMatchObject({
      ok: false,
      error: { code: "not-in-lobby" },
    });
  });

  it("lets the host start over after the lobby expired", async () => {
    const host = await client();
    await create(host);
    time += WAITING_IDLE_MS;
    app.sweep();
    await next(host, "lobby:closed");
    expect(await send(host, "lobby:create", { playerName: "Ana" })).toMatchObject({ ok: true });
  });
});

describe("forwardedAddress", () => {
  const socketWith = (headers: Record<string, string | string[]>) =>
    ({ handshake: { headers, address: "10.0.0.1" } }) as unknown as GameSocket;

  it("takes the last entry, which the proxy added", () => {
    expect(forwardedAddress(socketWith({ "x-forwarded-for": "6.6.6.6, 203.0.113.7" }))).toBe(
      "203.0.113.7",
    );
  });

  it("joins a header that arrives as several headers", () => {
    expect(forwardedAddress(socketWith({ "x-forwarded-for": ["6.6.6.6", "203.0.113.7"] }))).toBe(
      "203.0.113.7",
    );
  });

  it("uses the socket address when the header is missing or empty", () => {
    expect(forwardedAddress(socketWith({}))).toBe("10.0.0.1");
    expect(forwardedAddress(socketWith({ "x-forwarded-for": " , " }))).toBe("10.0.0.1");
    expect(forwardedAddress(socketWith({ "x-forwarded-for": "" }))).toBe("10.0.0.1");
  });

  it("skips the entries added by the inner proxies when there are several", () => {
    const socket = socketWith({ "x-forwarded-for": "6.6.6.6, 203.0.113.7, 172.16.0.2" });
    expect(forwardedAddress(socket, 2)).toBe("203.0.113.7");
    expect(forwardedAddress(socket, 4)).toBe("10.0.0.1");
  });
});

describe("rate limits", () => {
  it("limits how many lobbies one address can create", async () => {
    for (let i = 0; i < CREATE_LIMIT; i++) {
      const socket = await client();
      await create(socket, `P${i}`);
    }
    const socket = await client();
    expect(await send(socket, "lobby:create", { playerName: "Late" })).toMatchObject({
      ok: false,
      error: { code: "rate-limited" },
    });
    time += 61_000;
    expect(await send(socket, "lobby:create", { playerName: "Late" })).toMatchObject({ ok: true });
  });

  it("can't be dodged by faking the start of X-Forwarded-For behind a proxy", async () => {
    await app.close();
    app = createApp(
      { port: 0, host: "127.0.0.1", corsOrigins: ["*"], trustProxy: 1, createLimit: CREATE_LIMIT },
      { now: () => time },
    );
    port = await app.listen();
    // The proxy always appends the real address, so only the first entry differs.
    for (let i = 0; i < CREATE_LIMIT; i++) {
      const socket = await client({ "x-forwarded-for": `6.6.6.${i}, 203.0.113.7` });
      await create(socket, `P${i}`);
    }
    const socket = await client({ "x-forwarded-for": "6.6.6.99, 203.0.113.7" });
    expect(await send(socket, "lobby:create", { playerName: "Late" })).toMatchObject({
      ok: false,
      error: { code: "rate-limited" },
    });
    const other = await client({ "x-forwarded-for": "6.6.6.1, 198.51.100.9" });
    expect(await send(other, "lobby:create", { playerName: "Fine" })).toMatchObject({ ok: true });
  });

  it("uses the configured lobby creation limit", async () => {
    await app.close();
    app = createApp(
      { port: 0, host: "127.0.0.1", corsOrigins: ["*"], trustProxy: 0, createLimit: 2 },
      { now: () => time },
    );
    port = await app.listen();
    for (let i = 0; i < 2; i++) await create(await client(), `P${i}`);
    expect(await send(await client(), "lobby:create", { playerName: "Late" })).toMatchObject({
      ok: false,
      error: { code: "rate-limited" },
    });
  });

  it("gives each address its own limit behind two proxies", async () => {
    await app.close();
    app = createApp(
      { port: 0, host: "127.0.0.1", corsOrigins: ["*"], trustProxy: 2, createLimit: 1 },
      { now: () => time },
    );
    port = await app.listen();
    // The last entry is the inner proxy, the same for everyone.
    const a = await client({ "x-forwarded-for": "203.0.113.7, 172.16.0.2" });
    const b = await client({ "x-forwarded-for": "198.51.100.9, 172.16.0.2" });
    expect(await send(a, "lobby:create", { playerName: "Ana" })).toMatchObject({ ok: true });
    expect(await send(b, "lobby:create", { playerName: "Bo" })).toMatchObject({ ok: true });
  });

  it("warns once when X-Forwarded-For arrives but TRUST_PROXY is off", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await client();
    expect(warn).not.toHaveBeenCalled();
    await client({ "x-forwarded-for": "203.0.113.7" });
    await client({ "x-forwarded-for": "203.0.113.8" });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toMatch(/TRUST_PROXY is off/);
    warn.mockRestore();
  });

  it("warns when X-Forwarded-For has fewer entries than TRUST_PROXY", async () => {
    await app.close();
    app = createApp(
      { port: 0, host: "127.0.0.1", corsOrigins: ["*"], trustProxy: 2, createLimit: 5 },
      { now: () => time },
    );
    port = await app.listen();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await client({ "x-forwarded-for": "203.0.113.7" });
    expect(warn.mock.calls[0]?.[0]).toMatch(/TRUST_PROXY is 2/);
    warn.mockRestore();
  });

  it("limits how many events one socket can send", async () => {
    const socket = await client();
    const responses: Ack<unknown>[] = [];
    for (let i = 0; i < EVENT_LIMIT + 5; i++) responses.push(await send(socket, "lobby:leave", {}));
    const limited = responses.filter((r) => !r.ok && r.error.code === "rate-limited");
    expect(limited).toHaveLength(5);
    expect(socket.connected).toBe(true);
    time += 11_000;
    expect(await send(socket, "lobby:leave", {})).toMatchObject({
      ok: false,
      error: { code: "not-in-lobby" },
    });
  });

  it("counts invalid events too, so garbage can't flood the server", async () => {
    const socket = await client();
    const responses: Ack<unknown>[] = [];
    for (let i = 0; i < EVENT_LIMIT + 3; i++) responses.push(await send(socket, "lobby:join", {}));
    expect(responses.filter((r) => !r.ok && r.error.code === "rate-limited")).toHaveLength(3);
  });
});

describe("session:resume", () => {
  it("gives the seat back with the token and tells the other player", async () => {
    const host = await client();
    const { code } = await create(host);
    const guest = await client();
    const joined = (await send(guest, "lobby:join", { code, playerName: "Bo" })) as {
      data: JoinedData;
    };
    guest.disconnect();
    await next(host, "lobby:state");

    const hostSees = next<LobbyState>(host, "lobby:state");
    const back = await client();
    expect(await send(back, "session:resume", { code, token: joined.data.token })).toEqual({
      ok: true,
      data: joined.data,
    });
    expect((await hostSees).players[1]).toMatchObject({ name: "Bo", connected: true });

    time += RECONNECT_GRACE_MS * 2;
    app.sweep();
    expect(app.store.get(code)?.players).toHaveLength(2);
  });

  it("lets a new connection take over while the old one is still open", async () => {
    const host = await client();
    const { code, token } = await create(host);
    const again = await client();
    const dropped = new Promise((resolve) => host.once("disconnect", resolve));
    expect(await send(again, "session:resume", { code, token })).toMatchObject({
      ok: true,
      data: { seat: 0 },
    });
    await dropped;
    expect(app.store.get(code)?.players[0]?.connected).toBe(true);
  });

  it("refuses a wrong token or an unknown code the same way", async () => {
    const host = await client();
    const { code, token } = await create(host);
    const wrongToken = await send(await client(), "session:resume", { code, token: "nope" });
    const wrongCode = await send(await client(), "session:resume", { code: "ZZZZZZ", token });
    expect(wrongToken).toMatchObject({ ok: false, error: { code: "lobby-not-found" } });
    expect(wrongCode).toEqual(wrongToken);
  });

  it("refuses when the socket is already in a lobby", async () => {
    const host = await client();
    const { code, token } = await create(host);
    expect(await send(host, "session:resume", { code, token })).toMatchObject({
      ok: false,
      error: { code: "illegal-action", reason: "in-another-lobby" },
    });
  });
});
