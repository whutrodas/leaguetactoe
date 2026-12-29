import type { RoundView, Seat } from "@leaguetactoe/shared";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { championName, loadingArtUrl, type Champion } from "../../lib/champions.js";
import { useShrinkToFit } from "../../lib/fitText.js";
import { BrushDefs, BrushMark } from "./BrushMark.js";
import { CategoryIcon } from "./CategoryIcon.js";

interface Props {
  round: RoundView;
  seat: Seat;
  champions: ReadonlyMap<string, Champion>;
  selected: number | null;
  /** Cells the player may pick now (empty cells, or the opponent's when stealing is possible). */
  pickable: (cell: number) => boolean;
  onSelect: (cell: number) => void;
  /** Example answers for cells nobody claimed, shown after the round. */
  examples: ReadonlyMap<number, string>;
}

const MARK = ["X", "O"] as const;

export function Board({ round, seat, champions, selected, pickable, onSelect, examples }: Props) {
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage ?? "en";
  const nameOf = (id: string) => {
    const champion = champions.get(id);
    return champion ? championName(champion, language) : id;
  };

  const header = (category: RoundView["rows"][number]) => (
    <>
      <span className={`badge ${category.family}`}>
        <CategoryIcon labelKey={category.labelKey} />
      </span>
      <span className="board-head-name">{t(category.labelKey)}</span>
    </>
  );

  // A long label (some languages' skin categories) shrinks to fit its square instead of being cut.
  const board = useRef<HTMLDivElement>(null);
  const headers = [...round.rows, ...round.cols].map((category) => t(category.labelKey));
  useShrinkToFit(board, ".board-head", `${language}|${headers.join("|")}`);

  return (
    <div ref={board} className="board" role="grid" aria-label={t("game.board")}>
      <BrushDefs />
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
                    className="portrait"
                    src={loadingArtUrl(shown)}
                    alt=""
                    width={154}
                    height={280}
                    loading="lazy"
                  />
                )}
                {shown && <span className="cell-name">{nameOf(shown)}</span>}
                {cell.owner !== null && <BrushMark kind={MARK[cell.owner] ?? "X"} />}
                {theirs && canPick && <span className="steal-tag">{t("game.steal")}</span>}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
