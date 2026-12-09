import { useTranslation } from "react-i18next";

const RADIUS = 30;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

interface Props {
  secondsLeft: number | null;
  totalSeconds: number;
  /** It is the viewer's turn: the ring is blue, otherwise red. */
  mine: boolean;
}

/** A ring that empties as the turn runs out, with the seconds left inside it. */
export function TurnTimer({ secondsLeft, totalSeconds, mine }: Props) {
  const { t } = useTranslation();
  const left = secondsLeft ?? 0;
  const fraction = totalSeconds > 0 ? Math.min(1, Math.max(0, left / totalSeconds)) : 0;
  const urgent = secondsLeft !== null && secondsLeft <= 5;
  return (
    <div className={`timer ${mine ? "mine" : "theirs"}${urgent ? " urgent" : ""}`}>
      <svg viewBox="0 0 72 72" aria-hidden="true">
        <circle className="timer-track" cx="36" cy="36" r={RADIUS} />
        {/* A round cap would leave a dot on an empty ring, so an empty ring has no arc. */}
        {fraction > 0 && (
          <circle
            className="timer-arc"
            cx="36"
            cy="36"
            r={RADIUS}
            strokeDasharray={CIRCUMFERENCE}
            strokeDashoffset={CIRCUMFERENCE * (1 - fraction)}
          />
        )}
      </svg>
      <span className="timer-text" role="timer" aria-label={t("game.timeLeft")}>
        {secondsLeft === null ? "" : t("settings.seconds", { count: secondsLeft })}
      </span>
    </div>
  );
}
