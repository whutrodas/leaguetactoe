import { PlayerNameSchema } from "@leaguetactoe/shared";
import { readItem, writeItem } from "./storage.js";

const KEY = "ltt.nickname";

export const loadNickname = (): string => readItem(KEY) ?? "";
export const saveNickname = (nickname: string): void => writeItem(KEY, nickname.trim());

/** The trimmed nickname if it is valid, else null. */
export function validNickname(input: string): string | null {
  const parsed = PlayerNameSchema.safeParse(input);
  return parsed.success ? parsed.data : null;
}
