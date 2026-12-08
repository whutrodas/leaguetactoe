import { createClient } from "redis";
import type { KeyValue } from "./saver.js";

/** How long startup waits for Redis before going on without it. */
export const REDIS_STARTUP_WAIT_MS = 5000;

/**
 * A `KeyValue` backed by Redis. Startup waits a few seconds for the first
 * connection, so players coming back right after a restart find their games,
 * but the server starts even while Redis is down and keeps reconnecting in the
 * background. Meanwhile commands fail at once instead of queueing, so saves are
 * retried later and a player coming back gets an answer instead of hanging.
 */
export async function connectRedis(url: string): Promise<KeyValue> {
  const client = createClient({ url, disableOfflineQueue: true });
  let reported = false;
  client.on("error", (error: unknown) => {
    if (!reported) console.error("Redis error; games are not being saved until it is back", error);
    reported = true;
  });
  client.on("ready", () => {
    if (reported) console.log("Redis is back");
    reported = false;
  });
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([
    client.connect().catch(() => {
      // Reported by the error listener; the client keeps retrying.
    }),
    new Promise((resolve) => (timer = setTimeout(resolve, REDIS_STARTUP_WAIT_MS))),
  ]);
  clearTimeout(timer);
  return {
    get: (key) => client.get(key),
    set: async (key, value, ttlSeconds) => {
      await client.set(key, value, { expiration: { type: "EX", value: ttlSeconds } });
    },
    setIfAbsent: async (key, value, ttlSeconds) => {
      const reply = await client.set(key, value, {
        condition: "NX",
        expiration: { type: "EX", value: ttlSeconds },
      });
      return reply !== null;
    },
    del: async (key) => {
      await client.del(key);
    },
    close: async () => {
      if (client.isOpen) await client.close();
    },
  };
}
