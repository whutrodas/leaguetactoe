import { createApp } from "./app.js";
import { loadConfig } from "./config.js";

// Entry point: starts the server. Importing this file starts it, so tools that
// import packages (check:esm) load `app.js` instead.
const config = loadConfig();
const app = createApp(config);
const port = await app.listen();
console.log(`League Tac Toe server listening on ${config.host}:${port}`);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void app.close().finally(() => process.exit(0));
  });
}
