import { describe, expect, it } from "vitest";
import { GAME_NAME } from "./index.js";

describe("shared", () => {
  it("exports the game name", () => {
    expect(GAME_NAME).toBe("League Tac Toe");
  });
});
