import { z } from "zod";
import { CREATE_LIMIT } from "./lobby/handlers.js";

/**
 * Server settings, read from environment variables:
 *
 * - `PORT`: port to listen on. Default 3001. 0 picks a free port.
 * - `HOST`: address to bind. Default 0.0.0.0.
 * - `CORS_ORIGINS`: comma-separated list of web origins allowed to connect.
 *   Default http://localhost:5173 (the Vite dev server). `*` allows any.
 * - `TRUST_PROXY`: how many reverse proxies sit in front, so the client address
 *   (used for the lobby creation limit) is read from `X-Forwarded-For`: that
 *   many entries from the end, the one the outermost proxy added. `true` means
 *   1, `false` or unset means none. Too low and players share one limit; too
 *   high and clients can fake their address. The server logs a warning when the
 *   header doesn't fit the setting.
 * - `LOBBY_CREATE_LIMIT`: lobbies one address can create in a minute. Default 20.
 * - `REDIS_URL`: when set, lobbies and games are saved to this Redis and come
 *   back after a restart or deploy. Unset, they only live in memory.
 */
const ConfigSchema = z.object({
  port: z.number().int().min(0).max(65535),
  host: z.string().min(1),
  corsOrigins: z.array(z.string().min(1)).min(1),
  /** Number of trusted proxies in front; 0 reads the socket's own address. */
  trustProxy: z.number().int().min(0),
  createLimit: z.number().int().min(1),
  redisUrl: z.string().min(1).optional(),
});
export type ServerConfig = z.infer<typeof ConfigSchema>;

export const DEFAULT_PORT = 3001;
export const DEFAULT_CORS_ORIGINS = ["http://localhost:5173"];

/** Reads the config from `env`. Throws one error listing every bad variable. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const problems: string[] = [];

  const rawPort = env.PORT?.trim();
  let port = DEFAULT_PORT;
  if (rawPort) {
    port = Number(rawPort);
    if (!/^\d+$/.test(rawPort) || port > 65535)
      problems.push(`PORT must be 0-65535, got "${rawPort}"`);
  }

  const rawOrigins = env.CORS_ORIGINS?.trim();
  const corsOrigins = rawOrigins
    ? rawOrigins
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean)
    : DEFAULT_CORS_ORIGINS;
  const rawProxy = env.TRUST_PROXY?.trim().toLowerCase();
  let trustProxy = 0;
  if (rawProxy === "true") trustProxy = 1;
  else if (rawProxy && rawProxy !== "false") {
    trustProxy = Number(rawProxy);
    if (!/^\d+$/.test(rawProxy)) {
      problems.push(`TRUST_PROXY must be true, false or a number of proxies, got "${rawProxy}"`);
    }
  }

  const rawCreateLimit = env.LOBBY_CREATE_LIMIT?.trim();
  let createLimit = CREATE_LIMIT;
  if (rawCreateLimit) {
    createLimit = Number(rawCreateLimit);
    if (!/^\d+$/.test(rawCreateLimit) || createLimit < 1)
      problems.push(
        `LOBBY_CREATE_LIMIT must be a whole number of 1 or more, got "${rawCreateLimit}"`,
      );
  }

  const redisUrl = env.REDIS_URL?.trim() || undefined;
  if (redisUrl && !/^rediss?:\/\//.test(redisUrl)) {
    problems.push("REDIS_URL must start with redis:// or rediss://");
  }

  if (corsOrigins.length === 0) problems.push("CORS_ORIGINS has no origins");

  if (problems.length > 0) throw new Error(`Invalid server config: ${problems.join("; ")}`);
  return ConfigSchema.parse({
    port,
    host: env.HOST?.trim() || "0.0.0.0",
    corsOrigins,
    trustProxy,
    createLimit,
    redisUrl,
  });
}
