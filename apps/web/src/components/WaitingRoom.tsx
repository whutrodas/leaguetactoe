import type { LobbySettings, LobbyState } from "@leaguetactoe/shared";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { leaveLobby } from "../lib/connection.js";
import { startGame, updateSettings } from "../lib/lobby.js";
import { errorText, type RefusedRequest } from "../lib/errors.js";
import { ChatPanel } from "./chat/ChatPanel.js";
import { SettingsForm } from "./SettingsForm.js";
import { ShareLobby } from "./ShareLobby.js";

export function WaitingRoom({ lobby, seat }: { lobby: LobbyState; seat: number | null }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const isHost = seat === 0;
  const everyoneHere = lobby.players.length === 2 && lobby.players.every((p) => p.connected);

  type Response = { ok: true } | { ok: false; error: RefusedRequest };

  /** Shows what went wrong in the player's language, or clears the message. */
  const report = (response: Response) =>
    setError(response.ok ? null : errorText(t, response.error));

  // Changes the server hasn't confirmed yet. Each change builds on the last one
  // and they go out one at a time, so a quick second click can't undo the first.
  const [draft, setDraft] = useState<LobbySettings | null>(null);
  const wanted = useRef<LobbySettings | null>(null);
  const sending = useRef(false);

  const change = async (settings: LobbySettings) => {
    wanted.current = settings;
    setDraft(settings);
    if (sending.current) return;
    sending.current = true;
    let sent = settings;
    let response: Response;
    do {
      sent = wanted.current ?? sent;
      response = await updateSettings(sent);
    } while (response.ok && wanted.current !== sent);
    sending.current = false;
    wanted.current = null;
    // The server's lobby state, which came before its answer, is the truth now.
    setDraft(null);
    report(response);
  };

  const start = async () => {
    setStarting(true);
    const response = await startGame();
    setStarting(false);
    // On success the lobby becomes "playing" and this screen is replaced.
    report(response);
  };

  const leave = async () => {
    const response = await leaveLobby();
    // "not-in-lobby" means the seat is already gone, which is what we wanted.
    if (!response.ok && response.error.code !== "not-in-lobby") return report(response);
    void navigate("/");
  };

  // An empty seat already says "Waiting for an opponent", and the guest's settings say that only
  // the host starts, so the only hint left is for a player who dropped.
  const startHint =
    isHost && lobby.players.length === 2 && !everyoneHere ? t("lobby.startNeedsConnected") : null;

  // Left: the settings and the start button. Middle: the lobby, its players and the invite. Right: the chat.
  return (
    <div className="lobby">
      <section className="card lobby-settings">
        <SettingsForm
          settings={draft ?? lobby.settings}
          editable={isHost}
          onChange={(s) => void change(s)}
        />

        {startHint && <p className="hint">{startHint}</p>}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {/* Last in the card, level with Leave lobby in the other card. The guest sees it too,
            disabled: only the host starts. */}
        <button
          type="button"
          className="primary start"
          disabled={!isHost || !everyoneHere || starting}
          onClick={() => void start()}
        >
          {starting ? t("lobby.starting") : t("lobby.start")}
        </button>
      </section>

      <section className="card lobby-info">
        <h1>{t("lobby.title", { code: lobby.code })}</h1>

        <h2>{t("lobby.players")}</h2>
        <ul className="slots" aria-live="polite">
          {[0, 1].map((slot) => {
            const player = lobby.players.find((p) => p.seat === slot);
            if (!player) {
              return (
                <li key={slot} className="slot empty">
                  <span className="avatar" aria-hidden="true">
                    ?
                  </span>
                  <span className="slot-name">{t("lobby.waitingOpponent")}</span>
                </li>
              );
            }
            const mine = player.seat === seat;
            return (
              <li
                key={slot}
                className={`slot ${mine ? "mine" : "theirs"}${player.connected ? "" : " away"}`}
              >
                <span className="avatar" aria-hidden="true">
                  {[...player.name][0]?.toUpperCase() ?? ""}
                </span>
                <span className="slot-name">{player.name}</span>
                <span className="tags">
                  {player.host && <em>{t("lobby.host")}</em>}
                  {mine && <em>{t("lobby.you")}</em>}
                  {!player.connected && <em className="away-tag">{t("lobby.away")}</em>}
                </span>
              </li>
            );
          })}
        </ul>

        <ShareLobby code={lobby.code} />

        <button type="button" className="leave" onClick={() => void leave()}>
          {t("lobby.leave")}
        </button>
      </section>

      {seat !== null && (
        <section className="card lobby-chat">
          <ChatPanel lobby={lobby} seat={seat} collapsible={false} />
        </section>
      )}
    </div>
  );
}
