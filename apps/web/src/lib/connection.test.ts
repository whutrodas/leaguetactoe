import { beforeEach, describe, expect, it, vi } from "vitest";

type Listener = (...args: unknown[]) => void;

const fake = vi.hoisted(() => {
  const listeners = new Map<string, Listener>();
  const answers: Record<string, unknown> = {};
  const socket = {
    on(event: string, listener: Listener) {
      listeners.set(event, listener);
      return socket;
    },
    timeout() {
      return {
        emit(event: string, _payload: unknown, ack: Listener) {
          ack(null, answers[event]);
        },
      };
    },
  };
  return { socket, listeners, answers };
});

vi.mock("socket.io-client", () => ({ io: () => fake.socket }));

const { enterLobby, getCurrentLobby, leaveLobby, onCurrentLobbyChange } =
  await import("./connection.js");

const create = { event: "lobby:create", payload: { playerName: "Ana" } } as const;

beforeEach(() => {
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

  it("stays set when leaving fails", async () => {
    await enterLobby(create);
    fake.answers["lobby:leave"] = undefined;
    expect(await leaveLobby()).toEqual({ ok: false, error: { code: "network" } });
    expect(getCurrentLobby()).toBe("ABC234");
  });
});
