import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildGameData, type GameData } from "./build.js";

/** `packages/data/data`, found relative to this file in `dist` or `src`. */
const DEFAULT_DATA_DIR = fileURLToPath(new URL("../../data/", import.meta.url));

/** Reads the dataset files from disk and builds the game data. Server only. */
export function loadGameData(dir: string = DEFAULT_DATA_DIR): GameData {
  const read = (file: string) => readFileSync(join(dir, file), "utf8");
  return buildGameData({
    ddragonJson: read("ddragon-champions.json"),
    curatedTagsYaml: read("curated-tags.yaml"),
    kitTagsYaml: read("kit-tags.yaml"),
    loreTagsYaml: read("lore-tags.yaml"),
    skinLinesJson: read("skin-lines.json"),
    proPlayJson: read("pro-play.json"),
    proPlayersYaml: read("pro-players.yaml"),
  });
}
