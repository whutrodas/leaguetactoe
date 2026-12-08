import type { RoundView, Seat } from "@leaguetactoe/shared";
import { useTranslation } from "react-i18next";
import { championName, iconUrl, type Champion } from "../../lib/champions.js";
import { FamilyIcon } from "./FamilyIcon.js";

interface Props {
  round: RoundView;
  seat: Seat;
  version: string;
  champions: ReadonlyMap<string, Champion>;
  selected: number | null;
  /** Cells the player may pick now (empty cells, or the opponent's when stealing is possible). */
  pickable: (cell: number) => boolean;
  onSelect: (cell: number) => void;
  /** Example answers for cells nobody claimed, shown after the round. */
  examples: ReadonlyMap<number, string>;
}

const MARK = ["X", "O"] as const;

export function Board({
  round,
  seat,
  version,
  champions,
  selected,
  pickable,
  onSelect,
  examples,
}: Props) {
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage ?? "en";
  const nameOf = (id: string) => {
    const champion = champions.get(id);
    return champion ? championName(champion, language) : id;
  };

  const header = (category: RoundView["rows"][number]) => (
    <>
      <FamilyIcon family={category.family} />
      <span>{t(category.labelKey)}</span>
    </>
  );

  return (
    <div className="board" role="grid" aria-label={t("game.board")}>
      <div className="board-row" role="row">
        <div className="board-corner" aria-hidden="true" />
        {round.cols.map((category) => (
          <div key={category.id} className="board-head col" role="columnheader">
            {header(category)}
          </div>
        ))}
      </div>
      {round.rows.map((rowCategory, row) => (
        <div key={rowCategory.id} className="board-row" role="row">
          <div className="board-head row" role="rowheader">
            {header(rowCategory)}
          </div>
          {[0, 1, 2].map((col) => {
            const index = row * 3 + col;
            const cell = round.cells[index];
            if (!cell) return null;
            const mine = cell.owner === seat;
            const theirs = cell.owner !== null && !mine;
            const example = examples.get(index);
            const shown = cell.championId ?? example ?? null;
            const owner = cell.owner === null ? "empty" : mine ? "mine" : "theirs";
            const winning = round.winLine?.includes(index) ?? false;
            const canPick = pickable(index);
            const label = [
              `${t(rowCategory.labelKey)} / ${t(round.cols[col]?.labelKey ?? "")}`,
              cell.owner === null
                ? t("game.cellEmpty")
                : t(mine ? "game.cellMine" : "game.cellTheirs"),
              shown ? nameOf(shown) : "",
            ]
              .filter(Boolean)
              .join(", ");
            return (
              <button
                key={index}
                type="button"
                role="gridcell"
                className={`cell ${owner}${selected === index ? " selected" : ""}${winning ? " win" : ""}${example && !cell.championId ? " example" : ""}`}
                aria-label={label}
                aria-pressed={selected === index}
                disabled={!canPick}
                onClick={() => onSelect(index)}
              >
                {shown && (
                  <img
                    src={iconUrl(version, champions.get(shown)?.icon ?? `${shown}.png`)}
                    alt=""
                    width={64}
                    height={64}
                    loading="lazy"
                  />
                )}
                {shown && <span className="cell-name">{nameOf(shown)}</span>}
                {cell.owner !== null && (
                  <span className="mark" aria-hidden="true">
                    {MARK[cell.owner]}
                  </span>
                )}
                {theirs && canPick && <span className="steal-tag">{t("game.steal")}</span>}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
