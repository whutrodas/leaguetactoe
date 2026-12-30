import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { ClientToServerEvents, ServerToClientEvents } from "@leaguetactoe/shared";
import { Server } from "socket.io";
import type { ServerConfig } from "./config.js";
import { createChatModule } from "./chat/chat.js";
import { registerHandlers, type Handlers, type SocketData } from "./handlers.js";
import { createLobbyModule, forwardedAddress, forwardedFor } from "./lobby/handlers.js";
import { LobbyStore } from "./lobby/store.js";
import { loadGameData } from "@leaguetactoe/data";
import { clientChampionList, indexGameData, type IndexedData } from "./game/dataset.js";
import { createGameModule, type Scheduler } from "./game/handlers.js";
import { LobbySaver, SNAPSHOT_VERSION, type KeyValue } from "./persist/saver.js";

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
  /**
   * Where lobbies are saved so they survive a restart (Redis in production).
   * Left out, they only live in memory. `close()` closes it.
   */
  keyValue?: KeyValue;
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
  /** Disconnects every client, stops listening and writes unsaved changes. */
  close(): Promise<void>;
  /** Writes unsaved changes now. For tests. */
  flush(): Promise<void>;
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
  const saver = options.keyValue
    ? new LobbySaver(options.keyValue, {
        snapshot: (code) => {
          const saved = store.get(code);
          if (!saved) return undefined;
          return {
            version: SNAPSHOT_VERSION,
            lobby: saved,
            game: game.snapshot(code),
            chat: chat.snapshot(code),
          };
        },
      })
    : undefined;
  const markChanged = (code: string) => saver?.markChanged(code);

  const chat = createChatModule(io, { now: options.now, onChanged: markChanged });

  const game = createGameModule(io, store, indexed, {
    now: options.now,
    random: options.random,
    scheduler: options.scheduler,
    log: chat.log,
    onLobbyChanged: (code) => {
      const changed = store.get(code);
      if (!changed) return;
      lobby.broadcastState(changed);
      // A player who left during the last round is gone as soon as the series ends.
      lobby.dropAwayAfterGame(code);
    },
    onChanged: markChanged,
  });

  /** One load per code at a time, so two players coming back load it once. */
  const loading = new Map<string, Promise<void>>();
  const load = async (code: string) => {
    if (!saver || store.get(code)) return;
    const saved = await saver.load(code);
    if (!saved || store.get(code)) return;
    const restored = store.restore(saved.lobby);
    if (!restored) return;
    if (saved.chat) chat.restore(code, saved.chat);
    if (saved.game && !game.restore(code, saved.game)) {
      // The game can't be rebuilt (the dataset changed): drop the lobby.
      store.leave(code, 0);
      chat.close(code);
      markChanged(code);
    }
  };

  const lobby = createLobbyModule(io, store, {
    now: options.now,
    onClosed: (code) => {
      game.close(code);
      chat.close(code);
      markChanged(code);
    },
    onResumed: game.sendState,
    onEntered: chat.sendHistory,
    onPresence: (code, seat, change) => chat.log(code, { type: "presence", seat, change }),
    onAbandoned: game.abandon,
    addressOf:
      config.trustProxy > 0 ? (socket) => forwardedAddress(socket, config.trustProxy) : undefined,
    createLimit: config.createLimit,
    onChanged: markChanged,
    load: saver
      ? (code) => {
          let pending = loading.get(code);
          if (!pending) {
            pending = load(code).finally(() => loading.delete(code));
            loading.set(code, pending);
          }
          return pending;
        }
      : undefined,
    reserve: saver ? (code) => saver.reserve(code) : undefined,
  });
  const handlers: Handlers = {
    ...lobby.handlers,
    ...game.handlers,
    ...chat.handlers,
    ...options.handlers,
  };
  const sweep = () => {
    lobby.sweep();
    chat.prune();
  };

  // A wrong TRUST_PROXY makes every player share one lobby creation limit, or
  // lets clients fake their address. Say so once, when the first request shows it.
  let proxyWarned = false;
  io.on("connection", (socket) => {
    if (!proxyWarned) {
      const entries = forwardedFor(socket).length;
      if (config.trustProxy === 0 && entries > 0) {
        proxyWarned = true;
        console.warn(
          "Requests carry X-Forwarded-For but TRUST_PROXY is off, so every player behind the proxy " +
            "shares one lobby creation limit. Set TRUST_PROXY to the number of proxies in front.",
        );
      } else if (config.trustProxy > 0 && entries < config.trustProxy) {
        proxyWarned = true;
        console.warn(
          `TRUST_PROXY is ${config.trustProxy} but a request's X-Forwarded-For has ${entries} ` +
            "entries. Check that the setting matches the number of proxies in front.",
        );
      }
    }
    registerHandlers(socket, handlers, { allow: lobby.allow, onEvent: lobby.onEvent });
    socket.on("disconnect", () => {
      chat.forget(socket);
      lobby.onDisconnect(socket);
    });
  });

  let timer: NodeJS.Timeout | undefined;

  return {
    httpServer,
    io,
    store,
    gameFor: game.gameFor,
    sweep,
    listen: () =>
      new Promise((resolve, reject) => {
        httpServer.once("error", reject);
        httpServer.listen(config.port, config.host, () => {
          timer = setInterval(sweep, SWEEP_INTERVAL_MS);
          timer.unref();
          resolve((httpServer.address() as AddressInfo).port);
        });
      }),
    close: async () => {
      clearInterval(timer);
      // io.close() also closes the HTTP server it is attached to.
      await new Promise<void>((resolve, reject) =>
        io.close((error) => (error ? reject(error) : resolve())),
      );
      // Saved after the disconnects, so the saved lobbies show nobody connected.
      await saver?.close();
    },
    flush: () => saver?.flush() ?? Promise.resolve(),
  };
}
