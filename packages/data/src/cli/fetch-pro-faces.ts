/* Usage: npm run fetch:pro-faces -w @leaguetactoe/data
 * Finds the newest Leaguepedia photo of every player in data/pro-players.yaml and writes where
 * each one lives to apps/web/src/lib/proFaces.json ({ "faker": "3/31/Faker2014.jpg" }). The web
 * app loads the images straight from Leaguepedia's image host; nothing is copied into this
 * repository. The photos are not under Leaguepedia's CC BY-SA text licence: their file pages mark
 * them as game or fair-use copyright, so they are credited, not relicensed. Players without a photo are left out and keep a plain icon. */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import {
  ProPlayersFileSchema,
  USER_AGENT,
  createCargoClient,
  imagePath,
  latestImageFiles,
} from "../index.js";

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const outFile = resolve(packageDir, "../../apps/web/src/lib/proFaces.json");
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

try {
  const players = ProPlayersFileSchema.parse(
    parse(readFileSync(resolve(packageDir, "data/pro-players.yaml"), "utf8")),
  );
  const client = createCargoClient({ log: (line) => console.log(line) });
  const pageOf = (player: { name: string; page?: string | undefined }) =>
    player.page ?? player.name;
  const quoted = players.map((p) => `'${pageOf(p).replace(/'/g, "\\'")}'`).join(",");
  const rows = await client.query({
    tables: "PlayerImages",
    fields: "FileName,Link,Tournament",
    where: `Link IN (${quoted})`,
    order_by: "FileName",
  });
  const files = latestImageFiles(rows);

  // File titles to image URLs, 50 at a time (the API's limit).
  const titles = players.flatMap((p) => {
    const file = files.get(pageOf(p).toLowerCase());
    return file ? [`File:${file}`] : [];
  });
  const paths = new Map<string, string>();
  for (let i = 0; i < titles.length; i += 50) {
    await sleep(2000);
    const params = new URLSearchParams({
      action: "query",
      format: "json",
      prop: "imageinfo",
      iiprop: "url",
      titles: titles.slice(i, i + 50).join("|"),
    });
    const response = await fetch(`https://lol.fandom.com/api.php?${params}`, {
      headers: { "User-Agent": USER_AGENT },
    });
    if (!response.ok) throw new Error(`imageinfo failed: ${response.status}`);
    const data = (await response.json()) as {
      query: {
        normalized?: { from: string; to: string }[];
        pages: Record<string, { title: string; imageinfo?: { url: string }[] }>;
      };
    };
    for (const page of Object.values(data.query.pages)) {
      const url = page.imageinfo?.[0]?.url;
      const path = url ? imagePath(url) : null;
      if (path) paths.set(page.title, path);
    }
  }

  const faces: Record<string, string> = {};
  const missing: string[] = [];
  for (const player of players) {
    const { slug, name } = player;
    const file = files.get(pageOf(player).toLowerCase());
    const path = file ? paths.get(`File:${file.replace(/_/g, " ")}`) : undefined;
    if (path) faces[slug] = path;
    else missing.push(name);
  }
  writeFileSync(outFile, `${JSON.stringify(faces, null, 2)}\n`);
  console.log(`Wrote ${Object.keys(faces).length} faces to ${outFile}`);
  if (missing.length > 0) console.log(`No photo for: ${missing.join(", ")}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
