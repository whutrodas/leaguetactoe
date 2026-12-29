/* Usage: npm run fetch:icons -w @leaguetactoe/data -- [--allow-failures]
 * Brings apps/web/src/assets/official-icons in line with the categories: downloads each official
 * icon from its source in apps/web/src/lib/officialIcons.json, replaces the ones that changed and
 * deletes the ones no category uses. A new skin line's icon is looked up on the wiki and its source
 * added to the list. Icons drawn for this game (null in the list) are left alone. When a download
 * fails the current picture stays; that is an error unless --allow-failures is given. ICONS_REPORT
 * names a file to write the report to, for the refresh workflow's pull request. */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  IconSourcesSchema,
  ProPlayDatasetSchema,
  SkinDatasetSchema,
  buildCategories,
  iconKeys,
  iconReportLines,
  syncIcons,
} from "../index.js";

const reportFile = process.env.ICONS_REPORT;
const allowFailures = process.argv.includes("--allow-failures");

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const webDir = resolve(packageDir, "../../apps/web/src");
const sourcesFile = resolve(webDir, "lib/officialIcons.json");
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));

try {
  const skins = SkinDatasetSchema.parse(readJson(resolve(packageDir, "data/skin-lines.json")));
  const proPlay = ProPlayDatasetSchema.parse(readJson(resolve(packageDir, "data/pro-play.json")));
  const { sources, report } = await syncIcons({
    // Not loadGameData: it stops when a new champion has no hand-written tags yet, which has
    // nothing to do with icons. Players show photos, so they are not needed.
    keys: iconKeys(buildCategories(skins, proPlay, [])),
    sources: IconSourcesSchema.parse(readJson(sourcesFile)),
    skinLineNames: Object.fromEntries(skins.skinLines.map(({ slug, name }) => [slug, name])),
    dir: resolve(webDir, "assets/official-icons"),
  });
  writeFileSync(sourcesFile, `${JSON.stringify(sources, null, 2)}\n`);
  const lines = iconReportLines(report);
  console.log(lines.length > 0 ? `Category icons:\n${lines.join("\n")}` : "Icons are up to date.");
  if (reportFile) writeFileSync(reportFile, lines.map((line) => `${line}\n`).join(""));
  if (report.failed.length > 0 && !allowFailures) process.exitCode = 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
