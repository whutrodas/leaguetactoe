// Usage: npm run fetch:icons
// Downloads the official category icons listed in apps/web/src/lib/officialIcons.json (category to
// source URL) into apps/web/src/assets/official-icons, named after their category. They are
// committed, so the game never loads them from another site. Icons already there are kept; delete
// one to download it again. Run it after adding a category or changing a URL.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const web = resolve(fileURLToPath(new URL(".", import.meta.url)), "../apps/web/src");
const outDir = resolve(web, "assets/official-icons");
const icons = JSON.parse(readFileSync(resolve(web, "lib/officialIcons.json"), "utf8"));

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
/** Sites answer some missing files with a web page, so check what came back. */
const isImage = (bytes, extension) =>
  extension === ".png"
    ? bytes.subarray(0, 4).equals(PNG_SIGNATURE)
    : /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/.test(
        bytes.toString("utf8"),
      );

mkdirSync(outDir, { recursive: true });
let failed = 0;
for (const [key, url] of Object.entries(icons)) {
  const extension = extname(new URL(url).pathname);
  const file = resolve(outDir, `${key}${extension}`);
  if (existsSync(file)) continue;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!isImage(bytes, extension)) throw new Error(`not a ${extension} image`);
    writeFileSync(file, bytes);
    console.log(`ok   ${key} (${bytes.length} bytes)`);
  } catch (error) {
    failed += 1;
    console.error(`FAIL ${key} ${url}: ${error.message}`);
  }
}
process.exitCode = failed > 0 ? 1 : 0;
