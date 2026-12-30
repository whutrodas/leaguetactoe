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
import { chatStore } from "./chatStore.js";
import { gameStore } from "./gameStore.js";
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

/** How long to wait before asking for the saved seat again after no answer. */
export const RESUME_RETRY_MS = 3_000;

/**
 * The one connection the whole app shares. Opened on first use. Every time it
 * connects, the saved token takes the player's seat back.
 */
export function getSocket(): GameSocket {
  if (socket) return socket;
  const created: GameSocket = io(SERVER_URL, { transports: ["websocket", "polling"] });
  lobbyStore.attach(created);
  gameStore.attach(created);
  chatStore.attach(created);
  created.on("connect", () => void resumeOnConnect(created));
  socket = created;
  return created;
}

/**
 * Opens the connection at startup when a seat is saved, so a page refresh
 * anywhere in the app puts the player back in their lobby. Until they leave it
 * they can't create or join another one.
 */
export function restoreSavedSeat(): void {
  if (loadSession()) getSocket();
}

/** Counts connects, so a retry loop from an older connect stops. */
let connects = 0;

async function resumeOnConnect(connected: GameSocket): Promise<void> {
  const run = ++connects;
  for (;;) {
    const session = loadSession();
    if (!session || lobbyStore.getSnapshot().seated) return;
    const response = await request("session:resume", { code: session.code, token: session.token });
    if (response.ok) return;
    if (response.error.code !== "network") {
      // The lobby closed or the seat was given up while we were away. Say so
      // if the lobby is on screen; otherwise just forget the seat.
      if (lobbyStore.getSnapshot().lobby) lobbyStore.close("gone");
      else clearSession();
      gameStore.reset();
      chatStore.reset();
      return;
    }
    // No answer in time. Ask again while connected; a new connect starts over.
    await new Promise((resolve) => setTimeout(resolve, RESUME_RETRY_MS));
    if (run !== connects || !connected.connected) return;
  }
}

/** The `session:resume` waiting for its answer, so two callers share one request. */
let pendingResume: Promise<Ack<JoinedData> | NetworkFailure> | null = null;

/** Sends one event and waits for the server's answer, or gives up after a while. */
export function request<E extends ClientEventName>(
  event: E,
  payload: ClientPayload<E>,
): Promise<Ack<ClientAckData[E]> | NetworkFailure> {
  // Asking twice would fail the second time, as the first already took the seat.
  if (event === "session:resume") {
    pendingResume ??= send("session:resume", payload as ClientPayload<"session:resume">).finally(
      () => (pendingResume = null),
    );
    return pendingResume as Promise<Ack<ClientAckData[E]> | NetworkFailure>;
  }
  return send(event, payload);
}

function send<E extends ClientEventName>(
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
    gameStore.reset();
    chatStore.reset();
  }
  return response;
}
