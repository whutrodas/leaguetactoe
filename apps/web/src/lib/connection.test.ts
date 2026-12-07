// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

type Listener = (...args: unknown[]) => void;

const fake = vi.hoisted(() => {
  const listeners = new Map<string, Listener>();
  const answers: Record<string, unknown> = {};
  const sent: string[] = [];
  const socket = {
    on(event: string, listener: Listener) {
      listeners.set(event, listener);
      return socket;
    },
    timeout() {
      return {
        emit(event: string, _payload: unknown, ack: Listener) {
          sent.push(event);
          ack(null, answers[event]);
        },
      };
    },
  };
  return { socket, listeners, answers, sent };
});

vi.mock("socket.io-client", () => ({ io: () => fake.socket }));

const { enterLobby, getCurrentLobby, leaveLobby, onCurrentLobbyChange } =
  await import("./connection.js");
const { lobbyStore } = await import("./lobbyStore.js");
const { loadSession, saveSession } = await import("./session.js");

const create = { event: "lobby:create", payload: { playerName: "Ana" } } as const;

beforeEach(() => {
  localStorage.clear();
  lobbyStore.reset();
  fake.sent.length = 0;
  fake.listeners.get("disconnect")?.();
  fake.answers["lobby:create"] = { ok: true, data: { code: "ABC234", seat: 0, token: "t" } };
  fake.answers["lobby:leave"] = { ok: true };
});

describe("current lobby", () => {
  it("is set by entering a lobby and cleared by leaving it", async () => {
    const changed = vi.fn();
    const stop = onCurrentLobbyChange(changed);
    await enterLobby(create);
    expect(getCurrentLobby()).toBe("ABC234");
    await leaveLobby();
    expect(getCurrentLobby()).toBeNull();
    expect(changed).toHaveBeenCalledTimes(2);
    stop();
  });

  it("stays unset when the server refuses", async () => {
    fake.answers["lobby:create"] = { ok: false, error: { code: "rate-limited", message: "x" } };
    await enterLobby(create);
    expect(getCurrentLobby()).toBeNull();
  });

  it("clears when the connection drops or the lobby closes", async () => {
    await enterLobby(create);
    fake.listeners.get("disconnect")?.();
    expect(getCurrentLobby()).toBeNull();
    await enterLobby(create);
    fake.listeners.get("lobby:closed")?.({ reason: "idle" });
    expect(getCurrentLobby()).toBeNull();
  });

  it("forgets the saved seat when leaving", async () => {
    saveSession({ code: "ABC234", seat: 0, token: "t" });
    await enterLobby(create);
    await leaveLobby();
    expect(loadSession()).toBeNull();
  });

  it("stays set when leaving fails", async () => {
    await enterLobby(create);
    fake.answers["lobby:leave"] = undefined;
    expect(await leaveLobby()).toEqual({ ok: false, error: { code: "network" } });
    expect(getCurrentLobby()).toBe("ABC234");
  });
});

describe("reconnecting", () => {
  const reconnect = () => {
    fake.listeners.get("disconnect")?.();
    fake.listeners.get("connect")?.();
  };

  beforeEach(() => {
    // The first connect only marks the socket as connected before.
    fake.listeners.get("connect")?.();
    saveSession({ code: "ABC234", seat: 0, token: "t" });
  });

  it("takes the saved seat back", async () => {
    fake.answers["session:resume"] = { ok: true, data: { code: "ABC234", seat: 0, token: "t" } };
    reconnect();
    await vi.waitFor(() => expect(getCurrentLobby()).toBe("ABC234"));
    expect(fake.sent).toContain("session:resume");
  });

  it("tells the player when the seat is gone", async () => {
    fake.answers["session:resume"] = {
      ok: false,
      error: { code: "lobby-not-found", message: "x" },
    };
    reconnect();
    await vi.waitFor(() =>
      expect(lobbyStore.getSnapshot().closed).toEqual({ code: "", reason: "gone" }),
    );
    expect(loadSession()).toBeNull();
  });

  it("keeps the seat when the server can't be reached", async () => {
    fake.answers["session:resume"] = undefined;
    reconnect();
    await Promise.resolve();
    expect(lobbyStore.getSnapshot().closed).toBeNull();
    expect(loadSession()).not.toBeNull();
  });
});
