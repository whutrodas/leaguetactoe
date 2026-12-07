import { loadGameData } from "@leaguetactoe/data";
import { DEFAULT_LOBBY_SETTINGS } from "@leaguetactoe/shared";
import { describe, expect, it, vi } from "vitest";
import { indexGameData } from "./dataset.js";
import { Game, NEXT_ROUND_DELAY_MS } from "./game.js";

const fail = vi.hoisted(() => ({ after: Infinity, calls: 0 }));

vi.mock("@leaguetactoe/data", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@leaguetactoe/data")>();
  return {
    ...actual,
    generateGrid: (...args: Parameters<typeof actual.generateGrid>) => {
      fail.calls += 1;
      if (fail.calls > fail.after) throw new actual.GridGenerationError("no grid");
      return actual.generateGrid(...args);
    },
  };
});

const indexed = indexGameData(loadGameData());

describe("when no grid can be built for the next round", () => {
  it("keeps the current grid instead of throwing", () => {
    fail.calls = 0;
    fail.after = 1;
    const game = Game.start({ ...DEFAULT_LOBBY_SETTINGS, format: "bo3" }, indexed, 1000, () => 0.3);
    const rows = game.round.rowIds;
    // Wrong answers until a draw can be offered, then a draw ends the round.
    const fits = new Set(game.answersForCell(0));
    const wrong = indexed.data.champions.find((c) => !fits.has(c.id))?.id as string;
    for (let i = 0; i < 8; i++) game.answer(game.round.turn, 0, wrong, 2000);
    const offerer = game.round.turn;
    game.offerDraw(offerer, 2000);
    game.respondToDraw(offerer === 0 ? 1 : 0, true, 2000);
    expect(game.round.status).toBe("draw");
    const now = 2000;
    expect(game.series.status).toBe("playing");
    expect(() => game.tick(now + NEXT_ROUND_DELAY_MS)).not.toThrow();
    expect(game.round.status).toBe("playing");
    expect(game.round.rowIds).toEqual(rows);
    expect(fail.calls).toBeGreaterThan(1);
  });
});
