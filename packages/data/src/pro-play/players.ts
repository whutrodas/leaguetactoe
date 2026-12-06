import { parse } from "yaml";
import { championIdLookup } from "./fetch.js";
import { ProPlayersFileSchema, type ProPlayer } from "./schema.js";

/**
 * Parses pro-players.yaml and resolves each player's champions to Data Dragon
 * ids. Throws listing every champion name with no match, and on duplicates.
 */
export function parseProPlayers(
  yamlText: string,
  champions: readonly { id: string; name: { en: string } }[],
): ProPlayer[] {
  const toId = championIdLookup(champions);
  const problems: string[] = [];
  const players = ProPlayersFileSchema.parse(parse(yamlText)).map(({ slug, name, champions }) => {
    const ids = new Set<string>();
    for (const champion of champions) {
      const id = toId(champion);
      if (!id) problems.push(`${slug}: unknown champion "${champion}"`);
      else if (ids.has(id)) problems.push(`${slug}: "${champion}" is listed twice`);
      else ids.add(id);
    }
    return { slug, name, championIds: [...ids].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)) };
  });
  if (problems.length > 0) throw new Error(`pro-players.yaml: ${problems.join("; ")}`);
  return players;
}
