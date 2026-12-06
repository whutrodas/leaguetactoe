/* Usage: npm run fetch:ddragon -w @leaguetactoe/data -- [--version=16.23.1] */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { fetchDdragonDataset } from "../ddragon/index.js";

const versionArg = process.argv.find((arg) => arg.startsWith("--version="));
const version = versionArg?.slice("--version=".length);

const outFile = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../data/ddragon-champions.json",
);

try {
  const dataset = await fetchDdragonDataset(version ? { version } : {});
  mkdirSync(dirname(outFile), { recursive: true });
  writeFileSync(
    outFile,
    `${JSON.stringify(dataset, null, 2)}
`,
  );
  console.log(
    `Wrote ${dataset.champions.length} champions (patch ${dataset.version}) to ${outFile}`,
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
