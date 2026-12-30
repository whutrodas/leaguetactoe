import { CHAT_MAX_LENGTH, type ChatEntry, type LobbyState, type Seat } from "@leaguetactoe/shared";
import type { TFunction } from "i18next";
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { sendChat, useChatSnapshot } from "../../lib/chat.js";
import { chatStore } from "../../lib/chatStore.js";
import { championName, useChampions } from "../../lib/champions.js";
import { errorText } from "../../lib/errors.js";

/** Whether the screen is wide enough for the chat to start open, beside the board. */
const startsOpen = (): boolean =>
  typeof window.matchMedia !== "function" || window.matchMedia("(min-width: 900px)").matches;

type LogLine = Extract<ChatEntry, { kind: "log" }>["event"];

/** The text of a log entry in the player's language. */
export function logText(
  t: TFunction,
  event: LogLine,
  nameOf: (seat: Seat) => string,
  championLabel: (id: string) => string,
): string {
  switch (event.type) {
    case "turn":
      return t(`chat.log.turn.${event.outcome}`, {
        name: nameOf(event.seat),
        champion: event.championId ? championLabel(event.championId) : "",
        row: event.row ? t(event.row) : "",
        col: event.col ? t(event.col) : "",
      });
    case "presence":
      return t(`chat.log.presence.${event.change}`, { name: nameOf(event.seat) });
    case "round-started":
    case "round-draw":
      return t(`chat.log.${event.type}`, { round: event.round });
    case "round-won":
      return t("chat.log.round-won", { name: nameOf(event.seat), round: event.round });
    default:
      return t(`chat.log.${event.type}`, { name: nameOf(event.seat) });
  }
}

/**
 * The room's chat: what the players write, with the server's log of plays,
 * timeouts and results in between. The player can mute the other one, which
 * hides their messages here (the log stays).
 */
export function ChatPanel({
  lobby,
  seat,
  startOpen = startsOpen(),
  collapsible = true,
}: {
  lobby: LobbyState;
  seat: number | null;
  startOpen?: boolean;
  /** False for a chat with a card of its own: it is always open and has a plain title. */
  collapsible?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const { entries, unread, muted, open } = useChatSnapshot();
  const list = useChampions();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const feed = useRef<HTMLOListElement>(null);
  const ids = useId();
  // Names stay known after a player leaves, so the log can still name them.
  const knownNames = useRef(new Map<Seat, string>());
  for (const player of lobby.players) knownNames.current.set(player.seat, player.name);
  const nameOf = (s: Seat) => knownNames.current.get(s) ?? "";

  const opponentSeat: Seat | null = seat === 0 ? 1 : seat === 1 ? 0 : null;
  const opponentName = opponentSeat === null ? "" : nameOf(opponentSeat);

  // The panel owns whether the chat counts as open, for the unread count.
  const wantsOpen = startOpen || !collapsible;
  useEffect(() => {
    chatStore.setOpen(wantsOpen);
    return () => chatStore.setOpen(false);
  }, [wantsOpen]);

  const champions = useMemo(
    () => new Map((list?.champions ?? []).map((champion) => [champion.id, champion])),
    [list],
  );
  const championLabel = (id: string) => {
    const champion = champions.get(id);
    return champion ? championName(champion, i18n.resolvedLanguage ?? "en") : id;
  };

  const shown = entries.filter(
    (entry) => !(muted && entry.kind === "message" && entry.seat !== seat),
  );

  // New entries scroll into view, unless the player scrolled up to read.
  const lastId = shown.at(-1)?.id;
  useEffect(() => {
    const element = feed.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [lastId, open]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const message = text.trim();
    if (!message || busy) return;
    setBusy(true);
    const response = await sendChat(message);
    setBusy(false);
    if (response.ok) {
      setText("");
      setError(null);
    } else {
      setError(errorText(t, response.error));
    }
  };

  const feedId = `${ids}-feed`;
  return (
    <section className={`chat${collapsible ? "" : " chat-card"}`} aria-label={t("chat.title")}>
      <header className="chat-head">
        {collapsible ? (
          <button
            type="button"
            className="chat-toggle"
            aria-expanded={open}
            aria-controls={feedId}
            onClick={() => chatStore.setOpen(!open)}
          >
            <span>{t("chat.title")}</span>
            {!open && unread > 0 && (
              <span className="chat-badge" aria-label={t("chat.unread", { count: unread })}>
                {unread}
              </span>
            )}
          </button>
        ) : (
          <h2>{t("chat.title")}</h2>
        )}
        {open && opponentName && (
          <button
            type="button"
            className="chat-mute"
            aria-pressed={muted}
            onClick={() => chatStore.setMuted(!muted)}
          >
            {t(muted ? "chat.unmute" : "chat.mute", { name: opponentName })}
          </button>
        )}
      </header>

      <div id={feedId} className="chat-body" hidden={!open}>
        {muted && <p className="hint">{t("chat.mutedNote", { name: opponentName })}</p>}
        <ol className="chat-feed" role="log" aria-live="polite" ref={feed}>
          {shown.length === 0 && <li className="chat-empty">{t("chat.empty")}</li>}
          {shown.map((entry) =>
            entry.kind === "message" ? (
              <li
                key={entry.id}
                className={`chat-message ${entry.seat === seat ? "mine" : "theirs"}`}
              >
                <strong>{nameOf(entry.seat)}</strong> <span>{entry.text}</span>
              </li>
            ) : (
              <li key={entry.id} className="chat-log">
                {logText(t, entry.event, nameOf, championLabel)}
              </li>
            ),
          )}
        </ol>

        <form className="chat-form" onSubmit={(event) => void submit(event)}>
          <input
            value={text}
            maxLength={CHAT_MAX_LENGTH}
            autoComplete="off"
            aria-label={t("chat.label")}
            placeholder={t("chat.placeholder")}
            onChange={(event) => setText(event.target.value)}
          />
          <button type="submit" disabled={busy || !text.trim()}>
            {t("chat.send")}
          </button>
        </form>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </div>
    </section>
  );
}
