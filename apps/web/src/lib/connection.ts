import type {
  Ack,
  ClientAckData,
  ClientEventName,
  ClientPayload,
  ClientToServerEvents,
  JoinedData,
  ServerToClientEvents,
} from "@leaguetactoe/shared";
import { io, type Socket } from "socket.io-client";
import { lobbyStore } from "./lobbyStore.js";
import { clearSession, loadSession } from "./session.js";

type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export const SERVER_URL = import.meta.env.VITE_SERVER_URL ?? "http://localhost:3001";

/** How long to wait for the server to answer before giving up. */
const ACK_TIMEOUT_MS = 10_000;

export interface NetworkFailure {
  ok: false;
  error: { code: "network" };
}

const NETWORK_FAILURE: NetworkFailure = { ok: false, error: { code: "network" } };

/** Events whose success seats this connection in a lobby. */
const SEATING_EVENTS: ReadonlySet<ClientEventName> = new Set([
  "lobby:create",
  "lobby:join",
  "session:resume",
]);

let socket: GameSocket | null = null;

/**
 * The one connection the whole app shares. Opened on first use. When it comes
 * back after a drop, the saved token takes the player's seat back.
 */
export function getSocket(): GameSocket {
  if (socket) return socket;
  const created: GameSocket = io(SERVER_URL, { transports: ["websocket", "polling"] });
  lobbyStore.attach(created);
  let connectedBefore = false;
  created.on("connect", () => {
    const session = loadSession();
    if (connectedBefore && session) void resumeAfterReconnect(session.code, session.token);
    connectedBefore = true;
  });
  socket = created;
  return created;
}

async function resumeAfterReconnect(code: string, token: string): Promise<void> {
  const response = await request("session:resume", { code, token });
  // The lobby closed or the seat was given up while we were away. A network
  // failure is left alone: the next reconnect tries again.
  if (!response.ok && response.error.code !== "network") lobbyStore.close("gone");
}

/** Sends one event and waits for the server's answer, or gives up after a while. */
export function request<E extends ClientEventName>(
  event: E,
  payload: ClientPayload<E>,
): Promise<Ack<ClientAckData[E]> | NetworkFailure> {
  return new Promise((resolve) => {
    const timed = getSocket().timeout(ACK_TIMEOUT_MS) as unknown as {
      emit(
        event: string,
        payload: unknown,
        done: (error: Error | null, response?: Ack<ClientAckData[E]>) => void,
      ): void;
    };
    timed.emit(event, payload, (error, response) => {
      if (error || !response) return resolve(NETWORK_FAILURE);
      if (response.ok && SEATING_EVENTS.has(event)) {
        const { code, seat } = (response as { data: JoinedData }).data;
        lobbyStore.seat({ code, seat });
      }
      resolve(response);
    });
  });
}

/**
 * The lobby the server has this connection seated in, if any. The server
 * refuses another create or join until the player leaves it, and it lets the
 * seat go by itself when the connection drops or the lobby closes.
 */
export const getCurrentLobby = (): string | null => lobbyStore.getSnapshot().seated?.code ?? null;

/** Calls `listener` whenever the current lobby (or anything else in the store) changes. */
export const onCurrentLobbyChange = (listener: () => void): (() => void) =>
  lobbyStore.subscribe(listener);

export type JoinRequest =
  | { event: "lobby:create"; payload: ClientPayload<"lobby:create"> }
  | { event: "lobby:join"; payload: ClientPayload<"lobby:join"> };

/** Creates or joins a lobby. A server that doesn't answer in time gives a `network` error. */
export function enterLobby(request_: JoinRequest): Promise<Ack<JoinedData> | NetworkFailure> {
  return request_.event === "lobby:create"
    ? request("lobby:create", request_.payload)
    : request("lobby:join", request_.payload);
}

/** Leaves the lobby this connection is seated in and forgets the saved seat. */
export async function leaveLobby(): Promise<Ack | NetworkFailure> {
  const response = await request("lobby:leave", {});
  // "not-in-lobby" means the seat is already gone, which is what we wanted.
  if (response.ok || response.error.code === "not-in-lobby") {
    clearSession();
    lobbyStore.reset();
  }
  return response;
}
