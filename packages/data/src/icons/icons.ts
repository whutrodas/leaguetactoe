import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { extname, join, parse } from "node:path";
import { z } from "zod";
import type { Category } from "../schema/index.js";

/**
 * Where each category's official icon comes from, by icon key ("region.ionia"). Null means the icon
 * is drawn for this game and bundled with the web app, so it is never looked for or replaced. This
 * is `apps/web/src/lib/officialIcons.json`.
 */
export const IconSourcesSchema = z.record(
  z.string().regex(/^[a-z0-9-]+\.[a-z0-9-]+$/),
  z
    .url()
    .regex(/^https:\/\/.+\.(png|svg)$/)
    .nullable(),
);
export type IconSources = z.infer<typeof IconSourcesSchema>;

/**
 * The icon keys the categories use: the first two parts of the label key, so every Worlds final
 * shares one icon. Pro players are left out, since they show a photo.
 */
export function iconKeys(categories: readonly Pick<Category, "labelKey">[]): string[] {
  const keys = categories.map(({ labelKey }) =>
    labelKey
      .replace(/^category\./, "")
      .split(".")
      .slice(0, 2)
      .join("."),
  );
  return [...new Set(keys)].filter((key) => key !== "pro.player");
}

const WIKI = "https://wiki.leagueoflegends.com/en-us/images";

/**
 * Where the League of Legends Wiki would keep a skin line's icon: its logo, its crest, or the
 * Teamfight Tactics trait with exactly the same name, best first.
 */
export function skinLineIconUrls(name: string): string[] {
  const file = encodeURIComponent(name.trim().replace(/\s+/g, "_"));
  return ["Logo", "Crest_icon", "TFT_icon"].map((kind) => `${WIKI}/${file}_${kind}.svg`);
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
const SVG_START = /^\s*(<\?xml[^>]*>\s*)*(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/;

/** Sites answer some missing files with a web page, so check what came back. SVGs may not hold scripts. */
function isImage(bytes: Buffer, extension: string): boolean {
  if (extension === ".png") return bytes.subarray(0, 4).equals(PNG_SIGNATURE);
  const text = bytes.toString("utf8");
  return SVG_START.test(text) && !/<script|\son[a-z]+\s*=/i.test(text);
}

const reasonOf = (error: unknown): string => {
  if (!(error instanceof Error)) return String(error);
  // Node's fetch only says "fetch failed"; the real reason is in error.cause.
  return error.cause ? String(error.cause) : error.message;
};

/** The image at a URL, or null when the site has no such file (404). Throws on anything else. */
async function download(fetchFn: typeof fetch, url: string): Promise<Buffer | null> {
  const response = await fetchFn(url, { signal: AbortSignal.timeout(15_000) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const extension = extname(new URL(url).pathname);
  if (!isImage(bytes, extension)) throw new Error(`not a usable ${extension} image`);
  return bytes;
}

export interface SyncIconsOptions {
  /** The icon keys the categories use, from `iconKeys`. */
  keys: readonly string[];
  sources: IconSources;
  /** Skin line names by slug, to look for the icon of a line that has no source yet. */
  skinLineNames: Readonly<Record<string, string>>;
  /** The folder with the pictures, named after their icon key ("region.ionia.png"). */
  dir: string;
  /** Injectable for tests. Defaults to the global fetch. */
  fetch?: typeof fetch;
}

export interface IconReport {
  /** Icon keys with a new picture. */
  added: string[];
  /** Icon keys whose picture changed. */
  updated: string[];
  /** Files deleted because no category uses them. */
  removed: string[];
  /** Skin lines whose icon was found on the wiki, with its URL. */
  found: Record<string, string>;
  /** Icon keys with no known official icon. The web app shows its drawn fallback. */
  withoutSource: string[];
  /** What could not be downloaded and why. The picture that was there, if any, is kept. */
  failed: { key: string; url: string; reason: string; kept: boolean }[];
}

const CONCURRENT_DOWNLOADS = 6;

/**
 * Brings the icon folder in line with the categories: every icon is downloaded and written when it
 * is new or different, and pictures no category uses are deleted. Sources are kept even then, since
 * a skin line can come back. A failed download never deletes or changes a picture.
 */
export async function syncIcons(
  options: SyncIconsOptions,
): Promise<{ sources: IconSources; report: IconReport }> {
  const { keys, skinLineNames, dir, fetch: fetchFn = fetch } = options;
  const sources: IconSources = { ...options.sources };
  const report: IconReport = {
    added: [],
    updated: [],
    removed: [],
    found: {},
    withoutSource: [],
    failed: [],
  };
  mkdirSync(dir, { recursive: true });
  const filesOf = (key: string) => readdirSync(dir).filter((file) => parse(file).name === key);

  const save = (key: string, url: string, bytes: Buffer) => {
    const file = `${key}${extname(new URL(url).pathname)}`;
    const path = join(dir, file);
    const before = filesOf(key);
    if (existsSync(path) && readFileSync(path).equals(bytes) && before.length === 1) return;
    writeFileSync(path, bytes);
    // The new source can be another kind of image.
    for (const old of before) if (old !== file) rmSync(join(dir, old));
    (before.length > 0 ? report.updated : report.added).push(key);
  };

  const sync = async (key: string) => {
    const source = sources[key];
    if (source === null) return;
    const name = key.startsWith("skin.") ? skinLineNames[key.slice("skin.".length)] : undefined;
    const candidates = source ? [source] : name ? skinLineIconUrls(name) : [];
    for (const url of candidates) {
      try {
        const bytes = await download(fetchFn, url);
        if (bytes) {
          save(key, url, bytes);
          if (!source) {
            sources[key] = url;
            report.found[key] = url;
          }
          return;
        }
        if (source) throw new Error("HTTP 404");
      } catch (error) {
        // Don't try the next name: a better icon may be there once the site answers again.
        const kept = filesOf(key).length > 0;
        report.failed.push({ key, url, reason: reasonOf(error), kept });
        return;
      }
    }
    report.withoutSource.push(key);
  };

  const queue = [...keys];
  await Promise.all(
    Array.from({ length: CONCURRENT_DOWNLOADS }, async () => {
      for (let key = queue.shift(); key !== undefined; key = queue.shift()) await sync(key);
    }),
  );

  const used = new Set(keys.filter((key) => sources[key] !== null));
  for (const file of readdirSync(dir)) {
    if (used.has(parse(file).name)) continue;
    rmSync(join(dir, file));
    report.removed.push(file);
  }

  // Downloads finish in any order; keep what is written and printed stable.
  report.added.sort();
  report.updated.sort();
  report.withoutSource.sort();
  report.failed.sort((a, b) => (a.key < b.key ? -1 : 1));
  const known = Object.keys(options.sources);
  const order = [...known, ...Object.keys(report.found).sort()];
  return { sources: Object.fromEntries(order.map((key) => [key, sources[key] ?? null])), report };
}

/** The report as Markdown list items, one per thing that changed or needs a look. */
export function iconReportLines(report: IconReport): string[] {
  const list = (keys: string[]) => keys.map((key) => `\`${key}\``).join(", ");
  const lines: string[] = [];
  if (report.added.length > 0) lines.push(`- New icons: ${list(report.added)}`);
  if (report.updated.length > 0) lines.push(`- Changed icons: ${list(report.updated)}`);
  if (report.removed.length > 0)
    lines.push(`- Removed, no category uses them: ${list(report.removed)}`);
  for (const [key, url] of Object.entries(report.found).sort())
    lines.push(
      `- Found on the wiki by the skin line's name, check that it fits: \`${key}\` ${url}`,
    );
  for (const key of report.withoutSource)
    lines.push(
      `- No official icon found for \`${key}\`, so it shows a drawn one. To give it one, add its URL to \`officialIcons.json\`.`,
    );
  for (const { key, url, reason, kept } of report.failed)
    lines.push(
      `- Could not download \`${key}\` (${reason}), ${kept ? "kept the current picture" : "it shows a drawn icon until the next refresh"}: ${url}`,
    );
  return lines;
}
