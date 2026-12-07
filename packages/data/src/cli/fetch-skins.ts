/* Usage: npm run fetch:skins -w @leaguetactoe/data -- [--patch=16.23] */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DdragonDatasetSchema, fetchSkinDataset } from "../index.js";

const patchArg = process.argv.find((arg) => arg.startsWith("--patch="));
const patch = patchArg?.slice("--patch=".length);

const dataDir = resolve(dirname(fileURLToPath(import.meta.url)), "../../data");
const outFile = resolve(dataDir, "skin-lines.json");

try {
  const { champions } = DdragonDatasetSchema.parse(
    JSON.parse(readFileSync(resolve(dataDir, "ddragon-champions.json"), "utf8")),
  );
  const dataset = await fetchSkinDataset(patch ? { champions, patch } : { champions });
  mkdirSync(dirname(outFile), { recursive: true });
  writeFileSync(
    outFile,
    `${JSON.stringify(dataset, null, 2)}
`,
  );
  console.log(
    `Wrote ${dataset.skinLines.length} skin lines (patch ${dataset.patch}) to ${outFile}`,
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
