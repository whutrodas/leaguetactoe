import type { LobbySettings, LobbyState } from "@leaguetactoe/shared";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { leaveLobby } from "../lib/connection.js";
import { startGame, updateSettings } from "../lib/lobby.js";
import { errorKey } from "../lib/errors.js";
import { SettingsForm } from "./SettingsForm.js";
import { ShareLobby } from "./ShareLobby.js";

export function WaitingRoom({ lobby, seat }: { lobby: LobbyState; seat: number | null }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const isHost = seat === 0;
  const opponent = lobby.players.find((p) => p.seat === 1);
  const everyoneHere = lobby.players.length === 2 && lobby.players.every((p) => p.connected);

  type Response = { ok: true } | { ok: false; error: { code: string; message?: string } };

  /** Shows what went wrong, or clears the message. `preferServer` shows the server's own words. */
  const report = (response: Response, preferServer = false) => {
    if (response.ok) return setError(null);
    const { code, message } = response.error;
    setError(
      preferServer && message
        ? message
        : t(errorKey(code), { defaultValue: message ?? t("errors.generic") }),
    );
  };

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
    report(response, true);
  };

  const leave = async () => {
    const response = await leaveLobby();
    // "not-in-lobby" means the seat is already gone, which is what we wanted.
    if (!response.ok && response.error.code !== "not-in-lobby") return report(response);
    void navigate("/");
  };

  const startHint = !isHost
    ? t("lobby.hostStarts")
    : lobby.players.length < 2
      ? t("lobby.startNeedsOpponent")
      : !everyoneHere
        ? t("lobby.startNeedsConnected")
        : null;

  return (
    <div className="lobby">
      <section className="card">
        <h1>{t("lobby.title", { code: lobby.code })}</h1>

        <h2>{t("lobby.players")}</h2>
        <ul className="players" aria-live="polite">
          {lobby.players.map((p) => (
            <li key={p.seat} className={p.connected ? "" : "away"}>
              <span className="dot" aria-hidden="true" />
              {p.name}
              {p.host && <em> · {t("lobby.host")}</em>}
              {p.seat === seat && <em> · {t("lobby.you")}</em>}
              {!p.connected && <em> · {t("lobby.away")}</em>}
            </li>
          ))}
          {!opponent && <li className="empty">{t("lobby.waitingOpponent")}</li>}
        </ul>

        <SettingsForm
          settings={draft ?? lobby.settings}
          editable={isHost}
          onChange={(s) => void change(s)}
        />

        {isHost && (
          <button
            type="button"
            className="primary"
            disabled={!everyoneHere || starting}
            onClick={() => void start()}
          >
            {starting ? t("lobby.starting") : t("lobby.start")}
          </button>
        )}
        {startHint && <p className="hint">{startHint}</p>}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}

        <button type="button" className="link" onClick={() => void leave()}>
          {t("lobby.leave")}
        </button>
      </section>

      <ShareLobby code={lobby.code} />
    </div>
  );
}
