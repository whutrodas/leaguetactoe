import type { LobbySettings } from "@leaguetactoe/shared";
import { useSyncExternalStore } from "react";
import { request } from "./connection.js";
import { lobbyStore, type LobbySnapshot } from "./lobbyStore.js";
import { loadSession } from "./session.js";

export const useLobbySnapshot = (): LobbySnapshot =>
  useSyncExternalStore(lobbyStore.subscribe, lobbyStore.getSnapshot);

/** Takes the saved seat back, for example after a page refresh. */
export function resumeSavedSession(code: string) {
  const session = loadSession();
  if (!session || session.code !== code) return Promise.resolve(null);
  return request("session:resume", { code, token: session.token });
}

export const updateSettings = (settings: LobbySettings) => request("lobby:settings", { settings });
export const startGame = () => request("lobby:start", {});
