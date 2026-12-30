import { describe, expect, it } from "vitest";
import {
  CHAT_MAX_LENGTH,
  ChatEntrySchema,
  ChatHistorySchema,
  DEFAULT_LOBBY_SETTINGS,
  GameStateSchema,
  LobbySettingsSchema,
  clientEvents,
  parseClientPayload,
  serverEvents,
} from "./index.js";

describe("lobby settings", () => {
  it("accepts the defaults", () => {
    expect(LobbySettingsSchema.parse(DEFAULT_LOBBY_SETTINGS)).toEqual(DEFAULT_LOBBY_SETTINGS);
  });

  it("needs at least two different families and a turn time of 10-120 s", () => {
    const bad = (patch: object) =>
      LobbySettingsSchema.safeParse({ ...DEFAULT_LOBBY_SETTINGS, ...patch }).success;
    expect(bad({ families: ["lore"] })).toBe(false);
    expect(bad({ families: ["lore", "lore"] })).toBe(false);
    expect(bad({ families: ["lore", "kit"] })).toBe(true);
    expect(bad({ turnSeconds: 9 })).toBe(false);
    expect(bad({ turnSeconds: 121 })).toBe(false);
    expect(bad({ turnSeconds: 10.5 })).toBe(false);
    expect(bad({ format: "bo7" })).toBe(false);
  });
});

describe("parseClientPayload", () => {
  it("returns the parsed payload", () => {
    expect(parseClientPayload("game:answer", { cell: 3, championId: "Ahri" })).toEqual({
      ok: true,
      payload: { cell: 3, championId: "Ahri" },
    });
  });

  it("explains what is wrong", () => {
    const result = parseClientPayload("game:answer", { cell: 12, championId: "Ahri" });
    expect(result).toMatchObject({ ok: false, error: { code: "invalid-payload" } });
    expect(!result.ok && result.error.message).toMatch(/^cell: /);
  });

  it("has a schema for every client and server event", () => {
    expect(Object.keys(clientEvents)).toHaveLength(13);
    expect(Object.keys(serverEvents)).toHaveLength(7);
  });
});

describe("game state", () => {
  const category = { id: "region:demacia", family: "lore", labelKey: "category.region.demacia" };
  const round = {
    rows: [category, category, category],
    cols: [category, category, category],
    cells: Array.from({ length: 9 }, () => ({ owner: null, championId: null })),
    usedChampionIds: [],
    turn: 0,
    deadline: 1000,
    stealsLeft: [0, 0],
    drawOffer: null,
    canOfferDraw: false,
    status: "playing",
    winner: null,
    winLine: null,
  };
  const state = {
    seat: 0,
    series: {
      format: "bo1",
      wins: [0, 0],
      draws: 0,
      roundsPlayed: 0,
      status: "playing",
      winner: null,
      endedBy: null,
      forfeitedBy: null,
    },
    round,
    rematch: [],
    nextRoundAt: null,
    serverTime: 1,
  };

  it("accepts a client-safe state", () => {
    expect(GameStateSchema.safeParse(state).success).toBe(true);
  });

  it("refuses answer lists, so they can't be sent by accident", () => {
    const leaky = {
      ...state,
      round: { ...round, rows: [{ ...category, members: ["Ahri"] }, category, category] },
    };
    expect(GameStateSchema.safeParse(leaky).success).toBe(false);
    expect(
      GameStateSchema.safeParse({ ...state, round: { ...round, answers: [[]] } }).success,
    ).toBe(false);
  });
});

describe("chat", () => {
  it("trims a message and rejects an empty or too long one", () => {
    expect(parseClientPayload("chat:send", { text: "  gg  " })).toEqual({
      ok: true,
      payload: { text: "gg" },
    });
    for (const text of ["", "   ", "x".repeat(CHAT_MAX_LENGTH + 1)]) {
      expect(parseClientPayload("chat:send", { text }), JSON.stringify(text)).toMatchObject({
        ok: false,
        error: { code: "invalid-payload" },
      });
    }
    expect(parseClientPayload("chat:send", { text: "x".repeat(CHAT_MAX_LENGTH) }).ok).toBe(true);
  });

  it("accepts every kind of feed entry and nothing else", () => {
    const at = 1000;
    const entries = [
      { id: 0, at, kind: "message", seat: 1, text: "hi" },
      {
        id: 1,
        at,
        kind: "log",
        event: {
          type: "turn",
          outcome: "claimed",
          seat: 0,
          championId: "Ahri",
          row: "a",
          col: "b",
        },
      },
      {
        id: 2,
        at,
        kind: "log",
        event: {
          type: "turn",
          outcome: "timeout",
          seat: 0,
          championId: null,
          row: null,
          col: null,
        },
      },
      { id: 3, at, kind: "log", event: { type: "presence", seat: 1, change: "away" } },
      { id: 4, at, kind: "log", event: { type: "round-won", seat: 1, round: 2 } },
    ];
    for (const entry of entries) expect(ChatEntrySchema.safeParse(entry).success).toBe(true);
    expect(
      ChatEntrySchema.safeParse({ id: 5, at, kind: "message", seat: 2, text: "x" }).success,
    ).toBe(false);
    expect(
      ChatEntrySchema.safeParse({ id: 5, at, kind: "log", event: { type: "nope" } }).success,
    ).toBe(false);
    expect(ChatHistorySchema.safeParse({ entries }).success).toBe(true);
  });
});
