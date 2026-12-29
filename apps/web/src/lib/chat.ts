import { useSyncExternalStore } from "react";
import { chatStore, type ChatSnapshot } from "./chatStore.js";
import { request } from "./connection.js";

export const useChatSnapshot = (): ChatSnapshot =>
  useSyncExternalStore(chatStore.subscribe, chatStore.getSnapshot);

export const sendChat = (text: string) => request("chat:send", { text });
