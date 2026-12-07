import { describe, expect, it } from "vitest";
import { RateLimiter } from "./rate-limit.js";

describe("RateLimiter", () => {
  it("allows up to the limit in a window, then refuses", () => {
    const limiter = new RateLimiter(3, 1000);
    expect([0, 100, 200, 300].map((t) => limiter.allow("a", t))).toEqual([true, true, true, false]);
  });

  it("allows again once old hits leave the window", () => {
    const limiter = new RateLimiter(2, 1000);
    limiter.allow("a", 0);
    limiter.allow("a", 500);
    expect(limiter.allow("a", 999)).toBe(false);
    expect(limiter.allow("a", 1000)).toBe(true);
  });

  it("counts keys separately", () => {
    const limiter = new RateLimiter(1, 1000);
    expect(limiter.allow("a", 0)).toBe(true);
    expect(limiter.allow("b", 0)).toBe(true);
    expect(limiter.allow("a", 1)).toBe(false);
  });

  it("does not count refused hits", () => {
    const limiter = new RateLimiter(1, 1000);
    limiter.allow("a", 0);
    limiter.allow("a", 900);
    expect(limiter.allow("a", 1000)).toBe(true);
  });

  it("forgets and prunes keys", () => {
    const limiter = new RateLimiter(1, 1000);
    limiter.allow("a", 0);
    limiter.forget("a");
    expect(limiter.allow("a", 1)).toBe(true);
    limiter.prune(5000);
    expect(limiter.allow("a", 5001)).toBe(true);
  });
});
