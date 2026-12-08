import { useEffect, useState, useSyncExternalStore } from "react";
import { request } from "./connection.js";
import { gameStore, type GameSnapshot } from "./gameStore.js";

export const useGameSnapshot = (): GameSnapshot =>
  useSyncExternalStore(gameStore.subscribe, gameStore.getSnapshot);

export const submitAnswer = (cell: number, championId: string, steal: boolean) =>
  steal
    ? request("game:steal", { cell, championId })
    : request("game:answer", { cell, championId });
export const offerDraw = () => request("game:draw-offer", {});
export const respondToDraw = (accept: boolean) => request("game:draw-respond", { accept });
export const forfeitGame = () => request("game:forfeit", {});
export const requestRematch = () => request("game:rematch", {});

/**
 * Whole seconds left until `deadline` (server time), or null without one. The
 * clock offset lines this device up with the server, so both players see the
 * same countdown even when their clocks differ.
 */
export function secondsLeft(
  deadline: number | null,
  clockOffset: number,
  now: number,
): number | null {
  if (deadline === null) return null;
  return Math.max(0, Math.ceil((deadline - (now + clockOffset)) / 1000));
}

export function useSecondsLeft(deadline: number | null, clockOffset: number): number | null {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (deadline === null) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [deadline]);
  return secondsLeft(deadline, clockOffset, now);
}
