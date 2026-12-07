/**
 * Allows `limit` hits per key in any `windowMs` window (a sliding window). Used
 * per socket for events and per IP for lobby creation. `now` is passed in so
 * tests can use fake time.
 */
export class RateLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  /** Records a hit and returns true, or returns false when the key is over the limit. */
  allow(key: string, now: number): boolean {
    const recent = (this.hits.get(key) ?? []).filter((time) => now - time < this.windowMs);
    if (recent.length >= this.limit) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(now);
    this.hits.set(key, recent);
    return true;
  }

  /** Forgets a key, for example when a socket disconnects. */
  forget(key: string): void {
    this.hits.delete(key);
  }

  /** Drops keys with no hits in the window, so idle keys don't pile up. */
  prune(now: number): void {
    for (const [key, times] of this.hits) {
      if (times.every((time) => now - time >= this.windowMs)) this.hits.delete(key);
    }
  }
}
