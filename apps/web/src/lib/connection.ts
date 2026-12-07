import type {
  Ack,
  ClientToServerEvents,
  JoinedData,
  ServerToClientEvents,
} from "@leaguetactoe/shared";
import { io, type Socket } from "socket.io-client";

type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export const SERVER_URL = import.meta.env.VITE_SERVER_URL ?? "http://localhost:3001";

/** How long to wait for the server to answer before giving up. */
const ACK_TIMEOUT_MS = 10_000;

let socket: GameSocket | null = null;

/**
 * The lobby the server has this connection seated in, if any. The server
 * refuses another create or join until the player leaves it, and it lets the
 * seat go by itself when the connection drops or the lobby closes.
 */
let currentLobby: string | null = null;
const listeners = new Set<() => void>();

function setCurrentLobby(code: string | null): void {
  if (code === currentLobby) return;
  currentLobby = code;
  for (const listener of listeners) listener();
}

export const getCurrentLobby = (): string | null => currentLobby;

/** Calls `listener` whenever the current lobby changes. Returns the unsubscribe. */
export function onCurrentLobbyChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The one connection the whole app shares. Opened on first use. */
export function getSocket(): GameSocket {
  if (!socket) {
    socket = io(SERVER_URL, { transports: ["websocket", "polling"] });
    socket.on("disconnect", () => setCurrentLobby(null));
    socket.on("lobby:closed", () => setCurrentLobby(null));
  }
  return socket;
}

export interface NetworkFailure {
  ok: false;
  error: { code: "network" };
}

const NETWORK_FAILURE: NetworkFailure = { ok: false, error: { code: "network" } };

export type JoinRequest =
  | { event: "lobby:create"; payload: { playerName: string } }
  | { event: "lobby:join"; payload: { code: string; playerName: string } };

/**
 * Creates or joins a lobby. Resolves with the server's answer; if the server
 * can't be reached in time the answer is a `network` error instead of a hang.
 */
export function enterLobby(request: JoinRequest): Promise<Ack<JoinedData> | NetworkFailure> {
  return new Promise((resolve) => {
    const done = (error: Error | null, response?: Ack<JoinedData>) => {
      if (error || !response) return resolve(NETWORK_FAILURE);
      if (response.ok) setCurrentLobby(response.data.code);
      resolve(response);
    };
    const s = getSocket().timeout(ACK_TIMEOUT_MS);
    if (request.event === "lobby:create") s.emit("lobby:create", request.payload, done);
    else s.emit("lobby:join", request.payload, done);
  });
}

/** Leaves the lobby this connection is seated in. */
export function leaveLobby(): Promise<Ack | NetworkFailure> {
  return new Promise((resolve) => {
    getSocket()
      .timeout(ACK_TIMEOUT_MS)
      .emit("lobby:leave", {}, (error: Error | null, response?: Ack) => {
        if (error || !response) return resolve(NETWORK_FAILURE);
        // "not-in-lobby" means the seat is already gone, which is what we wanted.
        if (response.ok || response.error.code === "not-in-lobby") setCurrentLobby(null);
        resolve(response);
      });
  });
}
