import { z } from "zod";
import { ChatEntrySchema, ChatHistorySchema, ChatSendPayloadSchema } from "./chat.js";
import {
  EmptyPayloadSchema,
  GameAnswerPayloadSchema,
  GameDrawRespondPayloadSchema,
  GameRevealSchema,
  GameStateSchema,
  GameTurnResultSchema,
  LobbyClosedSchema,
  LobbyCreatePayloadSchema,
  LobbyJoinPayloadSchema,
  LobbySettingsPayloadSchema,
  LobbyStateSchema,
  SessionResumePayloadSchema,
  type ErrorInfo,
} from "./schemas.js";

/**
 * Every event a client can send, with the schema its payload must match. The
 * server checks each payload against these before running a handler.
 */
export const clientEvents = {
  "lobby:create": LobbyCreatePayloadSchema,
  "lobby:join": LobbyJoinPayloadSchema,
  "lobby:leave": EmptyPayloadSchema,
  "lobby:settings": LobbySettingsPayloadSchema,
  "lobby:start": EmptyPayloadSchema,
  "session:resume": SessionResumePayloadSchema,
  "game:answer": GameAnswerPayloadSchema,
  "game:steal": GameAnswerPayloadSchema,
  "game:draw-offer": EmptyPayloadSchema,
  "game:draw-respond": GameDrawRespondPayloadSchema,
  "game:forfeit": EmptyPayloadSchema,
  "game:rematch": EmptyPayloadSchema,
  "chat:send": ChatSendPayloadSchema,
} as const;

/** Every event the server can send. */
export const serverEvents = {
  "lobby:state": LobbyStateSchema,
  "lobby:closed": LobbyClosedSchema,
  "game:state": GameStateSchema,
  "game:turn-result": GameTurnResultSchema,
  "game:reveal": GameRevealSchema,
  "chat:entry": ChatEntrySchema,
  "chat:history": ChatHistorySchema,
} as const;

export type ClientEventName = keyof typeof clientEvents;
export type ServerEventName = keyof typeof serverEvents;
export type ClientPayload<E extends ClientEventName> = z.infer<(typeof clientEvents)[E]>;
export type ServerPayload<E extends ServerEventName> = z.infer<(typeof serverEvents)[E]>;

/** The answer to a client event: it worked (with optional data) or it did not. */
export type Ack<T = undefined> =
  (T extends undefined ? { ok: true } : { ok: true; data: T }) | { ok: false; error: ErrorInfo };

/** Handed out when a player creates or joins a lobby. */
export interface JoinedData {
  code: string;
  seat: 0 | 1;
  /** Secret for `session:resume`. Keep it; don't show it. */
  token: string;
}

/** What each client event's ack carries on success. */
export interface ClientAckData {
  "lobby:create": JoinedData;
  "lobby:join": JoinedData;
  "lobby:leave": undefined;
  "lobby:settings": undefined;
  "lobby:start": undefined;
  "session:resume": JoinedData;
  "game:answer": undefined;
  "game:steal": undefined;
  "game:draw-offer": undefined;
  "game:draw-respond": undefined;
  "game:forfeit": undefined;
  "game:rematch": undefined;
  "chat:send": undefined;
}

/** Event maps in the shape Socket.IO's generics expect. */
export type ClientToServerEvents = {
  [E in ClientEventName]: (
    payload: ClientPayload<E>,
    ack: (response: Ack<ClientAckData[E]>) => void,
  ) => void;
};

export type ServerToClientEvents = {
  [E in ServerEventName]: (payload: ServerPayload<E>) => void;
};

/** Checks a payload for a client event. Returns the parsed payload or a reason. */
export function parseClientPayload<E extends ClientEventName>(
  event: E,
  payload: unknown,
): { ok: true; payload: ClientPayload<E> } | { ok: false; error: ErrorInfo } {
  const result = clientEvents[event].safeParse(payload);
  if (result.success) return { ok: true, payload: result.data as ClientPayload<E> };
  const issue = result.error.issues[0];
  const where = issue && issue.path.length > 0 ? `${issue.path.join(".")}: ` : "";
  return {
    ok: false,
    error: { code: "invalid-payload", message: `${where}${issue?.message ?? "Invalid payload"}` },
  };
}
