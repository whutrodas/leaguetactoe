import { describe, expect, it } from "vitest";
import {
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
    expect(Object.keys(clientEvents)).toHaveLength(12);
    expect(Object.keys(serverEvents)).toHaveLength(5);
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
