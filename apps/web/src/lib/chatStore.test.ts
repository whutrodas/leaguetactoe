import { CHAT_HISTORY_LIMIT, type ChatEntry } from "@leaguetactoe/shared";
import { describe, expect, it } from "vitest";
import { ChatStore } from "./chatStore.js";

const message = (id: number, seat: 0 | 1, text = `m${id}`): ChatEntry => ({
  id,
  at: 1000 + id,
  kind: "message",
  seat,
  text,
});
const log = (id: number): ChatEntry => ({
  id,
  at: 1000 + id,
  kind: "log",
  event: { type: "round-started", round: 1 },
});

function setup(mySeat: number | null = 0) {
  const handlers: Record<string, (payload: never) => void> = {};
  const store = new ChatStore(() => mySeat);
  store.attach({
    on: (event: string, fn: (payload: never) => void) => (handlers[event] = fn),
  } as never);
  const send = (event: string, payload?: unknown) => handlers[event]?.(payload as never);
  return { store, send };
}

describe("ChatStore", () => {
  it("replaces the feed with the history it is sent", () => {
    const { store, send } = setup();
    send("chat:entry", message(0, 1));
    send("chat:history", { entries: [log(0), message(1, 1), message(2, 0)] });
    expect(store.getSnapshot().entries.map((e) => e.id)).toEqual([0, 1, 2]);
    expect(store.getSnapshot().unread).toBe(0);
  });

  it("adds new entries in order and ignores ones it already has", () => {
    const { store, send } = setup();
    send("chat:history", { entries: [message(0, 1), message(1, 1)] });
    send("chat:entry", message(1, 1, "again")); // already in the history
    send("chat:entry", message(2, 1));
    send("chat:entry", message(2, 1, "duplicate"));
    expect(store.getSnapshot().entries.map((e) => (e.kind === "message" ? e.text : ""))).toEqual([
      "m0",
      "m1",
      "m2",
    ]);
  });

  it("keeps only the newest entries", () => {
    const { store, send } = setup();
    for (let id = 0; id < CHAT_HISTORY_LIMIT + 5; id++) send("chat:entry", log(id));
    const ids = store.getSnapshot().entries.map((e) => e.id);
    expect(ids).toHaveLength(CHAT_HISTORY_LIMIT);
    expect(ids[0]).toBe(5);
  });

  it("counts unread messages from the other player while closed", () => {
    const { store, send } = setup(0);
    send("chat:entry", message(0, 1));
    send("chat:entry", message(1, 0)); // mine
    send("chat:entry", log(2)); // the log is not a message
    send("chat:entry", message(3, 1));
    expect(store.getSnapshot().unread).toBe(2);
    store.setOpen(true);
    expect(store.getSnapshot().unread).toBe(0);
    send("chat:entry", message(4, 1));
    expect(store.getSnapshot().unread).toBe(0);
    store.setOpen(false);
    send("chat:entry", message(5, 1));
    expect(store.getSnapshot().unread).toBe(1);
  });

  it("does not count a muted player's messages", () => {
    const { store, send } = setup(0);
    store.setMuted(true);
    send("chat:entry", message(0, 1));
    expect(store.getSnapshot().unread).toBe(0);
    expect(store.getSnapshot().entries).toHaveLength(1); // still kept, just hidden on screen
    store.setMuted(false);
    send("chat:entry", message(1, 1));
    expect(store.getSnapshot().unread).toBe(1);
  });

  it("starts over when the lobby closes", () => {
    const { store, send } = setup();
    store.setMuted(true);
    send("chat:entry", message(0, 1));
    send("lobby:closed");
    expect(store.getSnapshot()).toEqual({ entries: [], unread: 0, muted: false, open: false });
  });

  it("tells listeners about each change", () => {
    const { store, send } = setup();
    let calls = 0;
    const stop = store.subscribe(() => calls++);
    send("chat:entry", message(0, 1));
    store.setMuted(true);
    stop();
    send("chat:entry", message(1, 1));
    expect(calls).toBe(2);
  });
});
