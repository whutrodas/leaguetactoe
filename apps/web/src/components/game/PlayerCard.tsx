interface Props {
  name: string;
  wins: number;
  /** "mine" is the viewer's own side (blue), "theirs" the opponent's (red). */
  side: "mine" | "theirs";
  /** The player whose turn it is. */
  active: boolean;
  /** Put the score before the name, so the two cards mirror each other. */
  mirrored?: boolean;
  /** The player left the lobby after the series. */
  gone?: boolean;
}

/** A player's initial in a ring of their side's color, with their name and series wins. */
export function PlayerCard({ name, wins, side, active, mirrored = false, gone = false }: Props) {
  return (
    <div
      className={`player ${side}${active ? " active" : ""}${mirrored ? " mirrored" : ""}${gone ? " gone" : ""}`}
    >
      <span className="avatar" aria-hidden="true">
        {[...name][0]?.toUpperCase() ?? ""}
      </span>
      <span className="player-name">{name}</span>
      <strong className="player-wins">{wins}</strong>
    </div>
  );
}
