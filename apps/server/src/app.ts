import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { ClientToServerEvents, ServerToClientEvents } from "@leaguetactoe/shared";
import { Server } from "socket.io";
import type { ServerConfig } from "./config.js";
import { registerHandlers, type Handlers, type SocketData } from "./handlers.js";
import { createLobbyModule, forwardedAddress } from "./lobby/handlers.js";
import { LobbyStore } from "./lobby/store.js";

export type GameServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;

/** How often idle lobbies are cleaned up. */
const SWEEP_INTERVAL_MS = 10_000;

export interface AppOptions {
  /** Replaces the built-in handler for an event. Used by tests. */
  handlers?: Handlers;
  /** Clock in ms. Replace in tests. */
  now?: () => number;
  store?: LobbyStore;
}

export interface App {
  httpServer: HttpServer;
  io: GameServer;
  store: LobbyStore;
  /** Removes idle lobbies now. Runs on a timer once listening. */
  sweep(): void;
  /** Starts listening and resolves with the port in use. */
  listen(): Promise<number>;
  /** Disconnects every client and stops listening. */
  close(): Promise<void>;
}

/**
 * Builds the HTTP server (`GET /health`) with Socket.IO attached. Nothing
 * listens until `listen()` is called, so tests can start it on a free port.
 */
export function createApp(config: ServerConfig, options: AppOptions = {}): App {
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

  const store = options.store ?? new LobbyStore({ now: options.now });
  const lobby = createLobbyModule(io, store, {
    now: options.now,
    addressOf: config.trustProxy ? forwardedAddress : undefined,
  });
  const handlers: Handlers = { ...lobby.handlers, ...options.handlers };

  io.on("connection", (socket) => {
    registerHandlers(socket, handlers, { allow: lobby.allow, onEvent: lobby.onEvent });
    socket.on("disconnect", () => lobby.onDisconnect(socket));
  });

  let timer: NodeJS.Timeout | undefined;

  return {
    httpServer,
    io,
    store,
    sweep: lobby.sweep,
    listen: () =>
      new Promise((resolve, reject) => {
        httpServer.once("error", reject);
        httpServer.listen(config.port, config.host, () => {
          timer = setInterval(lobby.sweep, SWEEP_INTERVAL_MS);
          timer.unref();
          resolve((httpServer.address() as AddressInfo).port);
        });
      }),
    close: () =>
      new Promise((resolve, reject) => {
        clearInterval(timer);
        // io.close() also closes the HTTP server it is attached to.
        void io.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}
