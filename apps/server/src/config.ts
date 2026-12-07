import { z } from "zod";

/**
 * Server settings, read from environment variables:
 *
 * - `PORT`: port to listen on. Default 3001. 0 picks a free port.
 * - `HOST`: address to bind. Default 0.0.0.0.
 * - `CORS_ORIGINS`: comma-separated list of web origins allowed to connect.
 *   Default http://localhost:5173 (the Vite dev server). `*` allows any.
 */
const ConfigSchema = z.object({
  port: z.number().int().min(0).max(65535),
  host: z.string().min(1),
  corsOrigins: z.array(z.string().min(1)).min(1),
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
  if (corsOrigins.length === 0) problems.push("CORS_ORIGINS has no origins");

  if (problems.length > 0) throw new Error(`Invalid server config: ${problems.join("; ")}`);
  return ConfigSchema.parse({ port, host: env.HOST?.trim() || "0.0.0.0", corsOrigins });
}
