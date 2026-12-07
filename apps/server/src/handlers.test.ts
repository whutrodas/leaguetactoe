import { describe, expect, it } from "vitest";
import { registerHandlers, type GameSocket } from "./handlers.js";

describe("registerHandlers", () => {
  it("answers an event without a handler as not implemented", async () => {
    const listeners = new Map<string, (...args: unknown[]) => void>();
    const socket = {
      on: (event: string, fn: (...args: unknown[]) => void) => listeners.set(event, fn),
    };
    registerHandlers(socket as unknown as GameSocket, {});
    const answer = await new Promise((resolve) => listeners.get("game:forfeit")?.({}, resolve));
    expect(answer).toMatchObject({ ok: false, error: { code: "not-implemented" } });
  });
});
