import type { LobbyState, Seat } from "@leaguetactoe/shared";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { leaveLobby } from "../../lib/connection.js";
import { errorKey } from "../../lib/errors.js";
import {
  forfeitGame,
  offerDraw,
  requestRematch,
  respondToDraw,
  submitAnswer,
  useGameSnapshot,
  useSecondsLeft,
} from "../../lib/game.js";
import { championName, useChampions } from "../../lib/champions.js";
import { Board } from "./Board.js";
import { ChampionPicker } from "./ChampionPicker.js";

type Response =
  { ok: true } | { ok: false; error: { code: string; message?: string; reason?: string } };

export function GameScreen({ lobby }: { lobby: LobbyState }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { state, clockOffset, lastTurn, reveal } = useGameSnapshot();
  const list = useChampions();
  const [selected, setSelected] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmForfeit, setConfirmForfeit] = useState(false);

  const round = state?.round ?? null;
  const turnSeconds = useSecondsLeft(
    round?.status === "playing" ? round.deadline : null,
    clockOffset,
  );
  const nextRoundSeconds = useSecondsLeft(state?.nextRoundAt ?? null, clockOffset);

  // A new turn or round invalidates a half-made choice and the last refusal.
  const turnKey = `${state?.series.roundsPlayed}:${round?.turn}:${round?.status}`;
  useEffect(() => {
    setSelected(null);
    setConfirmForfeit(false);
    setError(null);
  }, [turnKey]);

  const champions = useMemo(
    () => new Map((list?.champions ?? []).map((champion) => [champion.id, champion])),
    [list],
  );
  const examples = useMemo(
    () => new Map((reveal?.cells ?? []).map((c) => [c.cell, c.championId])),
    [reveal],
  );

  if (!state || !round) {
    return (
      <section className="card">
        <p>{t("game.loading")}</p>
      </section>
    );
  }

  const { seat, series } = state;
  const opponentSeat: Seat = seat === 0 ? 1 : 0;
  const nameOf = (s: Seat) => lobby.players.find((p) => p.seat === s)?.name ?? "";
  const playing = round.status === "playing" && series.status === "playing";
  const myTurn = playing && round.turn === seat;
  const canSteal = lobby.settings.steals && round.stealsLeft[seat] > 0;
  // From the server, not the board: a champion a steal replaced is still used.
  const used = new Set(round.usedChampionIds);

  const pickable = (cell: number) => {
    if (!myTurn || busy) return false;
    const owner = round.cells[cell]?.owner;
    return owner === null || (canSteal && owner === opponentSeat);
  };

  const report = (response: Response) => {
    if (response.ok) return setError(null);
    const { code, message, reason } = response.error;
    // Translated text first, like the lobby screens: the reason's own text,
    // then the code's. The server's (English) words only for a code the app
    // has no text for.
    const general = t(errorKey(code), { defaultValue: message ?? t("errors.generic") });
    setError(reason ? t(`errors.game.${reason}`, { defaultValue: general }) : general);
  };
  const act = async (run: () => Promise<Response>) => {
    setBusy(true);
    report(await run());
    setBusy(false);
  };

  const pick = (championId: string) => {
    if (selected === null) return;
    const steal = round.cells[selected]?.owner === opponentSeat;
    void act(() => submitAnswer(selected, championId, steal));
  };

  const pickLabel =
    selected === null
      ? ""
      : t(round.cells[selected]?.owner === opponentSeat ? "game.pickSteal" : "game.pickClaim", {
          row: t(round.rows[Math.floor(selected / 3)]?.labelKey ?? ""),
          col: t(round.cols[selected % 3]?.labelKey ?? ""),
        });

  const championLabel = (id: string) => {
    const champion = champions.get(id);
    return champion ? championName(champion, i18n.resolvedLanguage ?? "en") : id;
  };
  const latest = lastTurn?.result;
  const latestText = latest
    ? t(`game.turn.${latest.outcome}`, {
        name: nameOf(latest.seat),
        champion: latest.championId ? championLabel(latest.championId) : "",
      })
    : null;

  const roundText =
    round.status === "won"
      ? t(round.winner === seat ? "game.roundWon" : "game.roundLost", {
          name: nameOf(round.winner ?? seat),
        })
      : round.status === "draw"
        ? t("game.roundDraw")
        : null;

  const seriesText =
    series.status === "finished"
      ? series.endedBy === "forfeit"
        ? t(series.forfeitedBy === seat ? "game.youForfeited" : "game.opponentForfeited")
        : t(series.winner === seat ? "game.seriesWon" : "game.seriesLost")
      : null;

  const leave = async () => {
    const response = await leaveLobby();
    // "not-in-lobby" means the seat is already gone, which is what we wanted.
    if (!response.ok && response.error.code !== "not-in-lobby") return report(response);
    void navigate("/");
  };

  return (
    <div className="game">
      <header className="scorebar">
        <span className={seat === 0 ? "me" : ""}>
          {nameOf(0)} <strong>{series.wins[0]}</strong>
        </span>
        <span className="format">{t(`settings.formats.${series.format}`)}</span>
        <span className={seat === 1 ? "me" : ""}>
          <strong>{series.wins[1]}</strong> {nameOf(1)}
        </span>
      </header>

      {playing && (
        <div className={`turnbar ${myTurn ? "mine" : "theirs"}`} aria-live="polite">
          <strong>
            {myTurn ? t("game.yourTurn") : t("game.theirTurn", { name: nameOf(round.turn) })}
          </strong>
          <span className="clock" role="timer">
            {turnSeconds === null ? "" : t("settings.seconds", { count: turnSeconds })}
          </span>
          <progress
            max={lobby.settings.turnSeconds}
            value={turnSeconds ?? 0}
            aria-label={t("game.timeLeft")}
          />
        </div>
      )}

      {list ? (
        <Board
          round={round}
          seat={seat}
          version={list.version}
          champions={champions}
          selected={selected}
          pickable={pickable}
          onSelect={(cell) => setSelected(cell === selected ? null : cell)}
          examples={examples}
        />
      ) : (
        <p>{t("game.loading")}</p>
      )}

      {lobby.settings.steals && playing && (
        <p className="hint">
          {t("game.stealsLeft", {
            mine: round.stealsLeft[seat],
            theirs: round.stealsLeft[opponentSeat],
          })}
        </p>
      )}

      {myTurn && list && selected !== null && (
        <ChampionPicker
          champions={list.champions}
          version={list.version}
          used={used}
          label={pickLabel}
          busy={busy}
          onPick={pick}
          onCancel={() => setSelected(null)}
        />
      )}
      {myTurn && selected === null && <p className="hint">{t("game.pickACell")}</p>}

      {latestText && (
        <p className="latest" aria-live="polite">
          {latestText}
        </p>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}

      {playing && round.drawOffer === opponentSeat && (
        <div className="draw">
          <p>{t("game.drawOffered", { name: nameOf(opponentSeat) })}</p>
          <button type="button" disabled={busy} onClick={() => void act(() => respondToDraw(true))}>
            {t("game.accept")}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void act(() => respondToDraw(false))}
          >
            {t("game.decline")}
          </button>
        </div>
      )}
      {playing && round.drawOffer === seat && <p className="hint">{t("game.drawWaiting")}</p>}
      {myTurn && round.canOfferDraw && (
        <button type="button" disabled={busy} onClick={() => void act(offerDraw)}>
          {t("game.offerDraw")}
        </button>
      )}

      {!playing && (
        <section className="result" aria-live="polite">
          {roundText && <h2>{roundText}</h2>}
          {seriesText && <h2>{seriesText}</h2>}
          {series.status === "playing" && nextRoundSeconds !== null && (
            <p>{t("game.nextRound", { count: nextRoundSeconds })}</p>
          )}
          {series.status === "finished" && series.endedBy === "score" && (
            <>
              {state.rematch.includes(opponentSeat) && !state.rematch.includes(seat) && (
                <p>{t("game.rematchAsked", { name: nameOf(opponentSeat) })}</p>
              )}
              <button
                type="button"
                className="primary"
                disabled={state.rematch.includes(seat) || busy}
                onClick={() => void act(requestRematch)}
              >
                {state.rematch.includes(seat) ? t("game.rematchWaiting") : t("game.rematch")}
              </button>
            </>
          )}
          {series.status === "finished" && (
            <button type="button" onClick={() => void leave()}>
              {t("lobby.back")}
            </button>
          )}
        </section>
      )}

      {series.status === "playing" &&
        (confirmForfeit ? (
          <div className="forfeit">
            <p>{t("game.forfeitConfirm")}</p>
            <button type="button" disabled={busy} onClick={() => void act(forfeitGame)}>
              {t("game.forfeitYes")}
            </button>
            <button type="button" onClick={() => setConfirmForfeit(false)}>
              {t("game.forfeitNo")}
            </button>
          </div>
        ) : (
          <button type="button" className="link" onClick={() => setConfirmForfeit(true)}>
            {t("game.forfeit")}
          </button>
        ))}
    </div>
  );
}
