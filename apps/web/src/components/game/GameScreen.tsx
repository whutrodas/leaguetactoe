import type { LobbyState, Seat } from "@leaguetactoe/shared";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { leaveLobby } from "../../lib/connection.js";
import { errorText } from "../../lib/errors.js";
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
import { PlayerCard } from "./PlayerCard.js";
import { TurnTimer } from "./TurnTimer.js";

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
    setError(errorText(t, response.error));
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

  const won = series.status === "finished" ? series.winner === seat : round.winner === seat;
  const resultTone =
    round.status === "draw" && series.status !== "finished" ? "draw" : won ? "win" : "loss";

  const leave = async () => {
    const response = await leaveLobby();
    // "not-in-lobby" means the seat is already gone, which is what we wanted.
    if (!response.ok && response.error.code !== "not-in-lobby") return report(response);
    void navigate("/");
  };

  return (
    <div className="game">
      <div className="game-main">
        <header className="match">
          <PlayerCard
            name={nameOf(0)}
            wins={series.wins[0]}
            side={seat === 0 ? "mine" : "theirs"}
            active={playing && round.turn === 0}
          />
          <div className="match-mid">
            {playing ? (
              <TurnTimer
                secondsLeft={turnSeconds}
                totalSeconds={lobby.settings.turnSeconds}
                mine={myTurn}
              />
            ) : (
              // Holds the ring's space so the board doesn't jump between rounds.
              <div className="timer" aria-hidden="true" />
            )}
            <span className="format">{t(`settings.formats.${series.format}`)}</span>
          </div>
          <PlayerCard
            name={nameOf(1)}
            wins={series.wins[1]}
            side={seat === 1 ? "mine" : "theirs"}
            active={playing && round.turn === 1}
            mirrored
          />
        </header>

        {playing && (
          <p className={`turn-label ${myTurn ? "mine" : "theirs"}`} aria-live="polite">
            {myTurn ? t("game.yourTurn") : t("game.theirTurn", { name: nameOf(round.turn) })}
          </p>
        )}

        {list ? (
          <Board
            round={round}
            seat={seat}
            champions={champions}
            selected={selected}
            pickable={pickable}
            onSelect={(cell) => setSelected(cell === selected ? null : cell)}
            examples={examples}
          />
        ) : (
          <p>{t("game.loading")}</p>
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
      </div>

      <aside className="game-side">
        {lobby.settings.steals && playing && (
          <p className="hint">
            {t("game.stealsLeft", {
              mine: round.stealsLeft[seat],
              theirs: round.stealsLeft[opponentSeat],
            })}
          </p>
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
            <button
              type="button"
              disabled={busy}
              onClick={() => void act(() => respondToDraw(true))}
            >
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
          <section className={`result ${resultTone}`} aria-live="polite">
            {roundText && !seriesText && <h2>{roundText}</h2>}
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
      </aside>
    </div>
  );
}
