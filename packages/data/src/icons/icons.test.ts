import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, parse } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadGameData } from "../dataset/index.js";
import {
  IconSourcesSchema,
  iconKeys,
  iconReportLines,
  skinLineIconUrls,
  syncIcons,
  type IconSources,
} from "./icons.js";

const svg = (id: string) => `<svg xmlns="http://www.w3.org/2000/svg"><path id="${id}"/></svg>`;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "icons-"));
});
afterEach(() => rmSync(dir, { recursive: true }));

const put = (file: string, content: string | Buffer) => writeFileSync(join(dir, file), content);
const read = (file: string) => readFileSync(join(dir, file), "utf8");

/** Runs a sync against made-up sites: URL to body, or to an error status. Others answer 404. */
const run = async (
  keys: string[],
  sources: IconSources,
  sites: Record<string, string | Buffer | number>,
  skinLineNames: Record<string, string> = {},
) => {
  const requested: string[] = [];
  const result = await syncIcons({
    keys,
    sources,
    skinLineNames,
    dir,
    fetch: (async (url: string) => {
      requested.push(url);
      const answer = sites[url] ?? 404;
      return typeof answer === "number"
        ? new Response(null, { status: answer })
        : new Response(new Uint8Array(Buffer.from(answer)));
    }) as typeof fetch,
  });
  return { ...result, requested };
};

const A = "https://icons.test/a.svg";
const B = "https://icons.test/b.svg";

describe("syncIcons", () => {
  it("downloads a new category's icon", async () => {
    const { report } = await run(["region.ionia"], { "region.ionia": A }, { [A]: svg("a") });
    expect(read("region.ionia.svg")).toBe(svg("a"));
    expect(report.added).toEqual(["region.ionia"]);
  });

  it("reports nothing when every icon is already right", async () => {
    put("region.ionia.svg", svg("a"));
    const { report } = await run(["region.ionia"], { "region.ionia": A }, { [A]: svg("a") });
    expect(iconReportLines(report)).toEqual([]);
  });

  it("replaces the picture when its source changes", async () => {
    put("region.ionia.svg", svg("a"));
    const sites = { [A]: svg("a"), [B]: svg("b") };
    const { report } = await run(["region.ionia"], { "region.ionia": B }, sites);
    expect(read("region.ionia.svg")).toBe(svg("b"));
    expect(report.updated).toEqual(["region.ionia"]);
  });

  it("leaves one file when the new source is another kind of image", async () => {
    put("region.ionia.svg", svg("a"));
    const url = "https://icons.test/a.png";
    const { report } = await run(["region.ionia"], { "region.ionia": url }, { [url]: PNG });
    expect(readdirSync(dir)).toEqual(["region.ionia.png"]);
    expect(report.updated).toEqual(["region.ionia"]);
  });

  it("deletes the picture of a category that is gone but remembers its source", async () => {
    put("skin.coven.svg", svg("a"));
    const { report, sources } = await run([], { "skin.coven": A }, {});
    expect(readdirSync(dir)).toEqual([]);
    expect(report.removed).toEqual(["skin.coven.svg"]);
    expect(sources).toEqual({ "skin.coven": A });
  });

  it("finds the icon of a new skin line by its name and records the source", async () => {
    const trait = skinLineIconUrls("Dark Star")[2]!;
    const { report, sources } = await run(
      ["skin.dark-star"],
      { "region.ionia": A },
      { [trait]: svg("star") },
      { "dark-star": "Dark Star" },
    );
    expect(trait).toMatch(/\/Dark_Star_TFT_icon\.svg$/);
    expect(read("skin.dark-star.svg")).toBe(svg("star"));
    expect(sources).toEqual({ "region.ionia": A, "skin.dark-star": trait });
    expect(report.found).toEqual({ "skin.dark-star": trait });
  });

  it("reports a category without a known icon instead of guessing", async () => {
    const names = { "trick-or-treat": "Trick or Treat" };
    const { report, sources } = await run(["skin.trick-or-treat", "region.new"], {}, {}, names);
    expect(readdirSync(dir)).toEqual([]);
    expect(sources).toEqual({});
    expect(report.withoutSource).toEqual(["region.new", "skin.trick-or-treat"]);
    expect(report.failed).toEqual([]);
  });

  it("never looks for an icon that is drawn for this game", async () => {
    const names = { "blood-moon": "Blood Moon" };
    const { report, requested, sources } = await run(
      ["skin.blood-moon"],
      { "skin.blood-moon": null },
      {},
      names,
    );
    expect(requested).toEqual([]);
    expect(sources).toEqual({ "skin.blood-moon": null });
    expect(iconReportLines(report)).toEqual([]);
  });

  it.each([
    ["the site is down", 503],
    ["the file is gone", 404],
    ["the site sends a web page", "<!DOCTYPE html><html></html>"],
    ["the image holds a script", "<svg><script>alert(1)</script></svg>"],
  ])("keeps the current picture and says so when %s", async (_name, answer) => {
    put("region.ionia.svg", svg("a"));
    const sites = { [A]: answer, [B]: svg("b") };
    const { report } = await run(
      ["region.ionia", "region.zaun"],
      { "region.ionia": A, "region.zaun": B },
      sites,
    );
    expect(read("region.ionia.svg")).toBe(svg("a"));
    expect(read("region.zaun.svg")).toBe(svg("b"));
    expect(report.failed).toMatchObject([{ key: "region.ionia", url: A, kept: true }]);
    expect(iconReportLines(report).join("\n")).toContain("kept the current picture");
  });

  it("does not settle for a lesser icon while the wiki has trouble", async () => {
    const [logo, , trait] = skinLineIconUrls("Dark Star") as [string, string, string];
    const { report, sources } = await run(
      ["skin.dark-star"],
      {},
      { [logo]: 503, [trait]: svg("star") },
      { "dark-star": "Dark Star" },
    );
    expect(sources).toEqual({});
    expect(report.failed).toMatchObject([{ key: "skin.dark-star", kept: false }]);
  });
});

describe("the committed icons", () => {
  const web = fileURLToPath(new URL("../../../../apps/web/src/", import.meta.url));
  const sources = IconSourcesSchema.parse(
    JSON.parse(readFileSync(join(web, "lib/officialIcons.json"), "utf8")),
  );

  /* Fails when a category or a source was added by hand: run `npm run fetch:icons`. */
  it("are exactly the ones the categories use", () => {
    const expected = iconKeys(loadGameData().categories).filter((key) => sources[key]);
    const files = readdirSync(join(web, "assets/official-icons")).map((file) => parse(file).name);
    expect(files.sort()).toEqual(expected.sort());
  });
});
