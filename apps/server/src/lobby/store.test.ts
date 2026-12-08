import { DEFAULT_LOBBY_SETTINGS, type LobbySettings } from "@leaguetactoe/shared";
import { describe, expect, it } from "vitest";
import { LOBBY_IDLE_MS, LobbyStore, PLAYING_IDLE_MS, WAITING_IDLE_MS } from "./store.js";

function setup() {
  let time = 1000;
  const store = new LobbyStore({ now: () => time });
  return { store, advance: (ms: number) => (time += ms) };
}

const settings: LobbySettings = {
  format: "bo5",
  steals: true,
  turnSeconds: 20,
  families: ["lore", "kit"],
};

describe("create", () => {
  it("returns a 6-character code and a token, with the default settings", () => {
    const { store } = setup();
    const created = store.create("Ana");
    if (!created.ok) throw new Error("rejected");
    expect(created.lobby.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(created.player.token.length).toBeGreaterThan(20);
    expect(created.player).toMatchObject({ seat: 0, name: "Ana", connected: true });
    expect(created.lobby.settings).toEqual(DEFAULT_LOBBY_SETTINGS);
    expect(created.lobby.status).toBe("waiting");
  });

  it("uses the settings it is given", () => {
    const created = setup().store.create("Ana", settings);
    expect(created.ok && created.lobby.settings).toEqual(settings);
  });

  it("gives every lobby a different code and token", () => {
    const { store } = setup();
    const made = Array.from({ length: 50 }, () => store.create("Ana"));
    const codes = new Set(made.map((m) => m.ok && m.lobby.code));
    const tokens = new Set(made.map((m) => m.ok && m.player.token));
    expect(codes.size).toBe(50);
    expect(tokens.size).toBe(50);
  });

  it("retries on a code clash", () => {
    const sequence = [0, 0, 0, 0, 0, 0, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
    let i = 0;
    const store = new LobbyStore({ random: () => sequence[i++ % sequence.length] as number });
    const first = store.create("Ana");
    const second = store.create("Bo");
    expect(first.ok && second.ok && first.lobby.code).not.toBe(second.ok && second.lobby.code);
  });
});

describe("join", () => {
  it("adds a second player in seat 1", () => {
    const { store } = setup();
    const created = store.create("Ana");
    if (!created.ok) throw new Error("rejected");
    const joined = store.join(created.lobby.code, "Bo");
    expect(joined.ok && joined.player).toMatchObject({ seat: 1, name: "Bo" });
    expect(created.lobby.players).toHaveLength(2);
  });

  it("says when the lobby does not exist", () => {
    expect(setup().store.join("ZZZZZZ", "Bo")).toMatchObject({
      ok: false,
      error: { code: "lobby-not-found" },
    });
  });

  it("allows at most 2 players", () => {
    const { store } = setup();
    const created = store.create("Ana");
    if (!created.ok) throw new Error("rejected");
    store.join(created.lobby.code, "Bo");
    expect(store.join(created.lobby.code, "Cy")).toMatchObject({
      ok: false,
      error: { code: "lobby-full" },
    });
  });

  it("refuses the other player's name, ignoring case", () => {
    const { store } = setup();
    const created = store.create("Ana");
    if (!created.ok) throw new Error("rejected");
    expect(store.join(created.lobby.code, "ANA")).toMatchObject({
      ok: false,
      error: { code: "illegal-action", reason: "name-taken" },
    });
  });

  it("does not let anyone join once the game started", () => {
    const { store } = setup();
    const created = store.create("Ana");
    if (!created.ok) throw new Error("rejected");
    created.lobby.status = "playing";
    expect(store.join(created.lobby.code, "Bo")).toMatchObject({ ok: false });
  });
});

describe("leave", () => {
  it("frees the seat when the guest leaves", () => {
    const { store } = setup();
    const created = store.create("Ana");
    if (!created.ok) throw new Error("rejected");
    store.join(created.lobby.code, "Bo");
    const left = store.leave(created.lobby.code, 1);
    expect(left).toMatchObject({ ok: true, closed: false });
    expect(created.lobby.players).toHaveLength(1);
    expect(store.join(created.lobby.code, "Cy").ok).toBe(true);
  });

  it("closes the lobby when the host leaves", () => {
    const { store } = setup();
    const created = store.create("Ana");
    if (!created.ok) throw new Error("rejected");
    expect(store.leave(created.lobby.code, 0)).toMatchObject({ ok: true, closed: true });
    expect(store.get(created.lobby.code)).toBeUndefined();
  });
});

describe("settings", () => {
  const lobbyWithGuest = () => {
    const ctx = setup();
    const created = ctx.store.create("Ana");
    if (!created.ok) throw new Error("rejected");
    ctx.store.join(created.lobby.code, "Bo");
    return { ...ctx, code: created.lobby.code };
  };

  it("lets the host change them", () => {
    const { store, code } = lobbyWithGuest();
    expect(store.setSettings(code, 0, settings).ok).toBe(true);
    expect(store.get(code)?.settings).toEqual(settings);
  });

  it("refuses the guest", () => {
    const { store, code } = lobbyWithGuest();
    expect(store.setSettings(code, 1, settings)).toMatchObject({
      ok: false,
      error: { code: "not-host" },
    });
  });

  it.each([
    ["one family", { ...settings, families: ["lore"] }],
    ["a repeated family", { ...settings, families: ["lore", "lore"] }],
    ["a 5 s timer", { ...settings, turnSeconds: 5 }],
    ["an unknown format", { ...settings, format: "bo7" }],
  ])("rejects %s and keeps the old settings", (_name, bad) => {
    const { store, code } = lobbyWithGuest();
    expect(store.setSettings(code, 0, bad)).toMatchObject({
      ok: false,
      error: { code: "invalid-payload" },
    });
    expect(store.get(code)?.settings).toEqual(DEFAULT_LOBBY_SETTINGS);
  });

  it("can't change once the game has started", () => {
    const { store, code } = lobbyWithGuest();
    const lobby = store.get(code);
    if (lobby) lobby.status = "playing";
    expect(store.setSettings(code, 0, settings)).toMatchObject({
      ok: false,
      error: { code: "illegal-action", reason: "settings-locked" },
    });
  });
});

describe("idle expiry", () => {
  it("gives a waiting lobby 10 minutes, so a friend has time to open the link", () => {
    const { store, advance } = setup();
    const created = store.create("Ana");
    if (!created.ok) throw new Error("rejected");
    advance(WAITING_IDLE_MS - 1);
    expect(store.expireIdle()).toEqual([]);
    advance(1);
    expect(store.expireIdle().map((l) => l.code)).toEqual([created.lobby.code]);
    expect(store.size).toBe(0);
  });

  it("removes a finished lobby after 2 minutes without activity", () => {
    const { store, advance } = setup();
    const created = store.create("Ana");
    if (!created.ok) throw new Error("rejected");
    store.setStatus(created.lobby.code, "finished");
    advance(LOBBY_IDLE_MS - 1);
    expect(store.expireIdle()).toEqual([]);
    advance(1);
    expect(store.expireIdle().map((l) => l.code)).toEqual([created.lobby.code]);
  });

  it("restarts the timer on activity", () => {
    const { store, advance } = setup();
    const created = store.create("Ana");
    if (!created.ok) throw new Error("rejected");
    advance(WAITING_IDLE_MS - 1);
    store.touch(created.lobby.code);
    advance(WAITING_IDLE_MS - 1);
    expect(store.expireIdle()).toEqual([]);
  });

  it("keeps a running game with a player connected for 30 minutes without activity", () => {
    const { store, advance } = setup();
    const created = store.create("Ana");
    if (!created.ok) throw new Error("rejected");
    const { code } = created.lobby;
    store.join(code, "Bo");
    store.setStatus(code, "playing");
    store.setConnected(code, 0, false);
    advance(LOBBY_IDLE_MS * 5);
    expect(store.expireIdle()).toEqual([]);
    store.setConnected(code, 1, false);
    expect(store.expireIdle().map((l) => l.code)).toEqual([code]);
  });

  it("ends a running game left open in a forgotten tab", () => {
    const { store, advance } = setup();
    const created = store.create("Ana");
    if (!created.ok) throw new Error("rejected");
    const { code } = created.lobby;
    store.join(code, "Bo");
    store.setStatus(code, "playing");
    advance(PLAYING_IDLE_MS - 1);
    expect(store.expireIdle()).toEqual([]);
    advance(1);
    expect(store.expireIdle().map((l) => l.code)).toEqual([code]);
  });
});

describe("restore", () => {
  it("puts a saved lobby back with nobody connected and fresh timers", () => {
    const { store } = setup();
    const created = store.create("Ana");
    if (!created.ok) throw new Error("rejected");
    const saved = structuredClone(created.lobby);
    const other = setup();
    other.advance(5000);
    const restored = other.store.restore(saved);
    expect(restored?.players).toEqual([
      expect.objectContaining({ name: "Ana", connected: false, disconnectedAt: 6000 }),
    ]);
    expect(restored?.lastActivity).toBe(6000);
    expect(other.store.resume(saved.code, created.player.token)).toMatchObject({ ok: true });
  });

  it("refuses a code that is already in use", () => {
    const { store } = setup();
    const created = store.create("Ana");
    if (!created.ok) throw new Error("rejected");
    expect(store.restore(structuredClone(created.lobby))).toBeUndefined();
  });
});

describe("toState", () => {
  it("never includes tokens", () => {
    const { store } = setup();
    const created = store.create("Ana");
    if (!created.ok) throw new Error("rejected");
    const state = store.toState(created.lobby);
    expect(JSON.stringify(state)).not.toContain(created.player.token);
    expect(state.players).toEqual([{ seat: 0, name: "Ana", connected: true, host: true }]);
  });
});
