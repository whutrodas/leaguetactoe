import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { connectRedis } from "./persist/redis.js";

// Entry point: starts the server. Importing this file starts it, so tools that
// import packages (check:esm) load `app.js` instead.
const config = loadConfig();
const keyValue = config.redisUrl ? await connectRedis(config.redisUrl) : undefined;
const app = createApp(config, { keyValue });
const port = await app.listen();
console.log(
  `League Tac Toe server listening on ${config.host}:${port}` +
    (keyValue ? ", saving lobbies to Redis" : ", lobbies in memory only"),
);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void app.close().finally(() => process.exit(0));
  });
}
