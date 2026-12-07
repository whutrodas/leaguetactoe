import {
  clientEvents,
  parseClientPayload,
  type Ack,
  type ClientAckData,
  type ClientEventName,
  type ClientPayload,
  type ClientToServerEvents,
  type ErrorInfo,
  type Seat,
  type ServerToClientEvents,
} from "@leaguetactoe/shared";
import type { Socket } from "socket.io";

/** What the server remembers about a connected socket. */
export interface SocketData {
  /** The lobby the socket is in, if any. */
  code?: string;
  seat?: Seat;
}

export type GameSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;

/** Runs a client event whose payload already passed validation. */
export type EventHandler<E extends ClientEventName> = (
  socket: GameSocket,
  payload: ClientPayload<E>,
) => Promise<Ack<ClientAckData[E]>> | Ack<ClientAckData[E]>;

export type Handlers = { [E in ClientEventName]?: EventHandler<E> };

export const fail = (
  code: ErrorInfo["code"],
  message: string,
): { ok: false; error: ErrorInfo } => ({
  ok: false,
  error: { code, message },
});

/** What an event does until the issue that builds it lands. */
const notImplemented = (event: string) => fail("not-implemented", `${event} is not available yet`);

export interface RegisterOptions {
  /** Returns false when the socket is sending too many events. */
  allow?: (socket: GameSocket) => boolean;
  /** Called for every valid event, for example to restart a lobby's idle timer. */
  onEvent?: (socket: GameSocket) => void;
}

/**
 * Wires every client event to its handler. A socket that sends too much is
 * refused with `rate-limited`. Each payload is checked against its zod schema
 * first, so handlers only ever see valid data; anything else is refused with
 * an `invalid-payload` error and never reaches a handler. Events without a
 * handler answer `not-implemented`.
 */
export function registerHandlers(
  socket: GameSocket,
  handlers: Handlers,
  options: RegisterOptions = {},
): void {
  for (const event of Object.keys(clientEvents) as ClientEventName[]) {
    socket.on(event, ((...args: unknown[]) => {
      // The ack is always the last argument, so a client that sends only an
      // ack (no payload) still gets an answer instead of waiting forever.
      const last = args[args.length - 1];
      const ack = typeof last === "function" ? (args.pop() as (response: unknown) => void) : null;
      const reply = ack ?? (() => {});
      const payload = args[0];
      if (options.allow && !options.allow(socket)) {
        return reply(fail("rate-limited", "You are sending too many requests, slow down"));
      }
      const parsed = parseClientPayload(event, payload);
      if (!parsed.ok) return reply({ ok: false, error: parsed.error });

      options.onEvent?.(socket);
      const handler = handlers[event] as EventHandler<typeof event> | undefined;
      if (!handler) return reply(notImplemented(event));
      Promise.resolve()
        .then(() => handler(socket, parsed.payload as never))
        .then(reply, (error: unknown) => {
          console.error(`Handler for ${event} failed`, error);
          reply(fail("internal-error", "Something went wrong"));
        });
    }) as never);
  }
}
