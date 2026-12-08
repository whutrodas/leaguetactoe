import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { ClientToServerEvents, ServerToClientEvents } from "@leaguetactoe/shared";
import { Server } from "socket.io";
import type { ServerConfig } from "./config.js";
import { registerHandlers, type Handlers, type SocketData } from "./handlers.js";
import { createLobbyModule, forwardedAddress } from "./lobby/handlers.js";
import { LobbyStore } from "./lobby/store.js";
import { loadGameData } from "@leaguetactoe/data";
import { clientChampionList, indexGameData, type IndexedData } from "./game/dataset.js";
import { createGameModule, type Scheduler } from "./game/handlers.js";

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
  /** The game data. Loaded from `packages/data` when left out. */
  data?: IndexedData;
  random?: () => number;
  /** Runs the turn timers. Replace in tests to fire them by hand. */
  scheduler?: Scheduler;
}

export interface App {
  httpServer: HttpServer;
  io: GameServer;
  store: LobbyStore;
  /** Every game, by lobby code. For tests. */
  gameFor: (code: string) => ReturnType<ReturnType<typeof createGameModule>["gameFor"]>;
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
  const indexed = options.data ?? indexGameData(loadGameData());
  // The only champion data clients get: ids, names and icons, no categories.
  const championsJson = JSON.stringify(clientChampionList(indexed));

  const httpServer = createServer((req, res) => {
    const path = (req.url ?? "").split("?")[0];
    if (req.method === "GET" && path === "/health") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ status: "ok" }));
      return;
    }
    if (req.method === "GET" && path === "/champions") {
      res.writeHead(200, {
        "content-type": "application/json",
        "cache-control": "public, max-age=3600",
        // The allowed origin depends on the request, so caches must key on it.
        vary: "origin",
        "access-control-allow-origin": config.corsOrigins.includes("*")
          ? "*"
          : (config.corsOrigins.find((origin) => origin === req.headers.origin) ??
            config.corsOrigins[0] ??
            ""),
      });
      res.end(championsJson);
      return;
    }
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "not-found" }));
  });

  const io: GameServer = new Server(httpServer, {
    cors: { origin: config.corsOrigins.includes("*") ? "*" : config.corsOrigins },
  });

  const store = options.store ?? new LobbyStore({ now: options.now, random: options.random });
  const game = createGameModule(io, store, indexed, {
    now: options.now,
    random: options.random,
    scheduler: options.scheduler,
    onLobbyChanged: (code) => {
      const changed = store.get(code);
      if (changed) lobby.broadcastState(changed);
    },
  });
  const lobby = createLobbyModule(io, store, {
    now: options.now,
    onClosed: game.close,
    onResumed: game.sendState,
    onAbandoned: game.abandon,
    addressOf: config.trustProxy ? forwardedAddress : undefined,
    createLimit: config.createLimit,
  });
  const handlers: Handlers = { ...lobby.handlers, ...game.handlers, ...options.handlers };

  io.on("connection", (socket) => {
    registerHandlers(socket, handlers, { allow: lobby.allow, onEvent: lobby.onEvent });
    socket.on("disconnect", () => lobby.onDisconnect(socket));
  });

  let timer: NodeJS.Timeout | undefined;

  return {
    httpServer,
    io,
    store,
    gameFor: game.gameFor,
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
