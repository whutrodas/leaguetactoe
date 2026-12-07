/* Usage: npm run fetch:pro-play -w @leaguetactoe/data -- [--refresh] [--last-year=<year>]
 * Fetches the champions played in the last three Worlds finals (every game of each final series)
 * into data/pro-play.json. Finals already in that file are reused, so a run only asks Leaguepedia
 * (two requests) once a new Worlds has finished. --last-year defaults to the latest finished
 * Worlds, so it moves forward on its own. Raw answers are cached for a day in
 * packages/data/.cache/leaguepedia. --refresh ignores the file and the cache and fetches all. Player signature champions are not fetched: they are curated in data/pro-players.yaml. */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DdragonDatasetSchema,
  ProPlayDatasetSchema,
  createCargoClient,
  fetchProPlayDataset,
  parseLastYear,
  type CargoCache,
} from "../index.js";

const refresh = process.argv.includes("--refresh");

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const dataDir = resolve(packageDir, "data");
const cacheDir = resolve(packageDir, ".cache/leaguepedia");
const outFile = resolve(dataDir, "pro-play.json");

/** Cached answers older than this are asked for again. */
const CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

const cacheFile = (key: string) =>
  resolve(cacheDir, `${createHash("sha256").update(key).digest("hex").slice(0, 32)}.json`);

const cache: CargoCache = {
  async get(key) {
    if (refresh) return undefined;
    try {
      const file = cacheFile(key);
      if (Date.now() - statSync(file).mtimeMs > CACHE_MAX_AGE_MS) return undefined;
      return readFileSync(file, "utf8");
    } catch {
      return undefined;
    }
  },
  async set(key, value) {
    mkdirSync(cacheDir, { recursive: true });
    writeFileSync(cacheFile(key), value);
  },
};

try {
  // Checked before anything is read or written, so a bad value leaves pro-play.json alone.
  const lastYear = parseLastYear(process.argv.slice(2));
  const { champions } = DdragonDatasetSchema.parse(
    JSON.parse(readFileSync(resolve(dataDir, "ddragon-champions.json"), "utf8")),
  );
  const startedAt = Date.now();
  const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;
  const client = createCargoClient({
    cache,
    log: (line) => console.log(`[${seconds(Date.now() - startedAt)}] ${line}`),
  });
  const dataset = await fetchProPlayDataset({
    client,
    champions,
    lastYear,
    previous:
      !refresh && existsSync(outFile)
        ? ProPlayDatasetSchema.parse(JSON.parse(readFileSync(outFile, "utf8")))
        : undefined,
  });
  mkdirSync(dirname(outFile), { recursive: true });
  writeFileSync(
    outFile,
    `${JSON.stringify(dataset, null, 2)}
`,
  );
  const { stats } = client;
  console.log(
    `Fetch took ${seconds(Date.now() - startedAt)}: ${stats.requests} requests ` +
      `(${stats.retries} retried, ${stats.cacheHits} pages from cache); ` +
      `waiting for answers ${seconds(stats.responseMs)}, gaps ${seconds(stats.gapMs)}, ` +
      `retry waits ${seconds(stats.retryWaitMs)}`,
  );
  console.log(
    `Wrote the Worlds finals of ${dataset.worldsFinals.map((f) => f.year).join(", ")} to ${outFile}`,
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
