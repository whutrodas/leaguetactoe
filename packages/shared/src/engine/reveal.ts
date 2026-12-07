import { CELL_COUNT, type RoundState } from "./round.js";

export interface RevealedCell {
  cell: number;
  /** A champion that fits the cell's row and column. */
  championId: string;
}

/**
 * Valid champion ids for a cell, from the server's grid. The reveal never sees
 * category predicates, only this list.
 */
export type AnswersForCell = (cell: number) => readonly string[];

/**
 * After a round ends, one example answer for every cell nobody claimed, so
 * players can see what they missed. Prefers a champion that was not used in the
 * round. `choose` picks among the candidates (default: the first), so the
 * server can make it random. Returns null while the round is still on, so
 * answers can't leak. A cell with no valid champion is skipped.
 */
export function revealUnclaimedCells(
  round: RoundState,
  answersForCell: AnswersForCell,
  choose: (candidates: readonly string[]) => string = (candidates) => candidates[0] as string,
): RevealedCell[] | null {
  if (round.status === "playing") return null;
  const used = new Set(round.usedChampionIds);
  const revealed: RevealedCell[] = [];
  for (let cell = 0; cell < CELL_COUNT; cell++) {
    if (round.cells[cell]?.owner !== null) continue;
    const all = answersForCell(cell);
    const unused = all.filter((id) => !used.has(id));
    const candidates = unused.length > 0 ? unused : all;
    if (candidates.length === 0) continue;
    revealed.push({ cell, championId: choose(candidates) });
  }
  return revealed;
}
