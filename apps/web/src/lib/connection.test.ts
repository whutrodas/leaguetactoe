// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Listener = (...args: unknown[]) => void;

const fake = vi.hoisted(() => {
  const listeners = new Map<string, Listener>();
  const answers: Record<string, unknown> = {};
  const sent: string[] = [];
  const socket = {
    connected: false,
    // Like socket.io, every listener of an event runs (the lobby and game
    // stores both listen to "lobby:closed").
    on(event: string, listener: Listener) {
      const before = listeners.get(event);
      listeners.set(
        event,
        before
          ? (...args) => {
              before(...args);
              listener(...args);
            }
          : listener,
      );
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

const { RESUME_RETRY_MS, enterLobby, getCurrentLobby, leaveLobby, onCurrentLobbyChange, request } =
  await import("./connection.js");
const { lobbyStore } = await import("./lobbyStore.js");
const { loadSession, saveSession } = await import("./session.js");

const create = { event: "lobby:create", payload: { playerName: "Ana" } } as const;

beforeEach(() => {
  localStorage.clear();
  lobbyStore.reset();
  fake.sent.length = 0;
  fake.socket.connected = false;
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
    fake.socket.connected = false;
    fake.listeners.get("disconnect")?.();
    fake.socket.connected = true;
    fake.listeners.get("connect")?.();
  };
  const showLobby = () =>
    fake.listeners.get("lobby:state")?.({
      code: "ABC234",
      status: "waiting",
      settings: {},
      players: [],
    });

  beforeEach(() => {
    // Connect before a seat is saved, so only the reconnect below resumes.
    fake.socket.connected = true;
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
    showLobby();
    fake.answers["session:resume"] = {
      ok: false,
      error: { code: "lobby-not-found", message: "x" },
    };
    reconnect();
    await vi.waitFor(() =>
      expect(lobbyStore.getSnapshot().closed).toEqual({ code: "ABC234", reason: "gone" }),
    );
    expect(loadSession()).toBeNull();
  });

  it("just forgets a gone seat when no lobby is on screen", async () => {
    fake.answers["session:resume"] = {
      ok: false,
      error: { code: "lobby-not-found", message: "x" },
    };
    reconnect();
    await vi.waitFor(() => expect(loadSession()).toBeNull());
    expect(lobbyStore.getSnapshot().closed).toBeNull();
  });

  describe("when the server doesn't answer", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it("keeps the seat and asks again while connected", async () => {
      showLobby();
      fake.answers["session:resume"] = undefined;
      reconnect();
      await vi.advanceTimersByTimeAsync(0);
      expect(lobbyStore.getSnapshot().closed).toBeNull();
      expect(loadSession()).not.toBeNull();
      expect(fake.sent.filter((e) => e === "session:resume")).toHaveLength(1);

      fake.answers["session:resume"] = { ok: true, data: { code: "ABC234", seat: 0, token: "t" } };
      await vi.advanceTimersByTimeAsync(RESUME_RETRY_MS);
      expect(fake.sent.filter((e) => e === "session:resume")).toHaveLength(2);
      expect(getCurrentLobby()).toBe("ABC234");
    });

    it("stops asking once the connection drops", async () => {
      fake.answers["session:resume"] = undefined;
      reconnect();
      await vi.advanceTimersByTimeAsync(0);
      fake.socket.connected = false;
      fake.listeners.get("disconnect")?.();
      await vi.advanceTimersByTimeAsync(RESUME_RETRY_MS * 3);
      expect(fake.sent.filter((e) => e === "session:resume")).toHaveLength(1);
    });
  });
});

describe("taking a seat back", () => {
  it("sends one request when two callers ask at once", async () => {
    fake.answers["session:resume"] = { ok: true, data: { code: "ABC234", seat: 0, token: "t" } };
    const payload = { code: "ABC234", token: "t" };
    const [a, b] = await Promise.all([
      request("session:resume", payload),
      request("session:resume", payload),
    ]);
    expect(a).toEqual(b);
    expect(fake.sent.filter((e) => e === "session:resume")).toHaveLength(1);
  });
});
