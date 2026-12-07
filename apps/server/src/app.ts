import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { ClientToServerEvents, ServerToClientEvents } from "@leaguetactoe/shared";
import { Server } from "socket.io";
import type { ServerConfig } from "./config.js";
import { registerHandlers, type Handlers } from "./handlers.js";

export type GameServer = Server<ClientToServerEvents, ServerToClientEvents>;

export interface App {
  httpServer: HttpServer;
  io: GameServer;
  /** Starts listening and resolves with the port in use. */
  listen(): Promise<number>;
  /** Disconnects every client and stops listening. */
  close(): Promise<void>;
}

/**
 * Builds the HTTP server (`GET /health`) with Socket.IO attached. Nothing
 * listens until `listen()` is called, so tests can start it on a free port.
 */
export function createApp(config: ServerConfig, handlers: Handlers = {}): App {
  const httpServer = createServer((req, res) => {
    const path = (req.url ?? "").split("?")[0];
    if (req.method === "GET" && path === "/health") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ status: "ok" }));
      return;
    }
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "not-found" }));
  });

  const io: GameServer = new Server(httpServer, {
    cors: { origin: config.corsOrigins.includes("*") ? "*" : config.corsOrigins },
  });
  io.on("connection", (socket) => registerHandlers(socket, handlers));

  return {
    httpServer,
    io,
    listen: () =>
      new Promise((resolve, reject) => {
        httpServer.once("error", reject);
        httpServer.listen(config.port, config.host, () => {
          resolve((httpServer.address() as AddressInfo).port);
        });
      }),
    close: () =>
      new Promise((resolve, reject) => {
        // io.close() also closes the HTTP server it is attached to.
        void io.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}
