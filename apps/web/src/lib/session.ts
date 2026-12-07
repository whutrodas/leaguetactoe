import { LobbyCodeSchema, type Seat } from "@leaguetactoe/shared";
import { readItem, removeItem, writeItem } from "./storage.js";

const KEY = "ltt.session";

export interface StoredSession {
  code: string;
  seat: Seat;
  /** Secret for `session:resume`. Only ever kept in this browser. */
  token: string;
}

export function saveSession(session: StoredSession): void {
  writeItem(KEY, JSON.stringify(session));
}

export function clearSession(): void {
  removeItem(KEY);
}

export function loadSession(): StoredSession | null {
  const raw = readItem(KEY);
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<StoredSession> | null;
    if (
      value &&
      LobbyCodeSchema.safeParse(value.code).success &&
      (value.seat === 0 || value.seat === 1) &&
      typeof value.token === "string" &&
      value.token.length > 0
    ) {
      return value as StoredSession;
    }
  } catch {
    // Fall through: a damaged entry is the same as none.
  }
  return null;
}
