import { describe, expect, it, vi } from "vitest";
import { DDRAGON_LOCALE, LOCALES } from "../schema/index.js";
import { fetchDdragonDataset, getLatestVersion } from "./fetch.js";

const entry = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  key: "1",
  name: id,
  tags: ["Mage"],
  partype: "Mana",
  stats: { attackrange: 550, hp: 600 },
  image: { full: `${id}.png`, sprite: "champion0.png" },
  title: "ignored extra field",
  ...overrides,
});

/**
 * A fake fetch serving versions.json and champion.json for every locale,
 * recording requested URLs. Non-English locales return "<id> (<locale>)" as the
 * name unless `localized` overrides the file for that locale.
 */
function fakeFetch(
  data: Record<string, unknown>,
  versions = ["16.2.1", "16.1.1"],
  localized: Record<string, Record<string, unknown>> = {},
) {
  const urls: string[] = [];
  const impl = vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    urls.push(url);
    if (url.endsWith("/api/versions.json")) return Response.json(versions);
    const locale = /\/data\/([a-z]{2}_[A-Z]{2})\/champion\.json$/.exec(url)?.[1];
    if (locale === "en_US") return Response.json({ version: versions[0], data });
    if (locale) {
      const names =
        localized[locale] ??
        Object.fromEntries(
          Object.entries(data).map(([key, value]) => {
            const { id } = value as { id: string };
            return [key, { id, name: `${id} (${locale})` }];
          }),
        );
      return Response.json({ version: versions[0], data: names });
    }
    return new Response("not found", { status: 404, statusText: "Not Found" });
  });
  return { fetch: impl as unknown as typeof fetch, urls };
}

describe("getLatestVersion", () => {
  it("returns the first (newest) version", async () => {
    const { fetch } = fakeFetch({});
    expect(await getLatestVersion(fetch)).toBe("16.2.1");
  });
});

describe("fetchDdragonDataset", () => {
  it("resolves the latest patch and requests its champion file", async () => {
    const { fetch, urls } = fakeFetch({ Ahri: entry("Ahri") });
    const dataset = await fetchDdragonDataset({ fetch });
    expect(dataset.version).toBe("16.2.1");
    expect(urls).toContain(
      "https://ddragon.leagueoflegends.com/cdn/16.2.1/data/en_US/champion.json",
    );
  });

  it("uses an explicit version without asking for versions.json", async () => {
    const { fetch, urls } = fakeFetch({ Ahri: entry("Ahri") });
    const dataset = await fetchDdragonDataset({ fetch, version: "16.1.1" });
    expect(dataset.version).toBe("16.1.1");
    expect(urls).not.toContain("https://ddragon.leagueoflegends.com/api/versions.json");
    expect(urls).toHaveLength(8);
    expect(urls.every((url) => url.includes("/cdn/16.1.1/"))).toBe(true);
  });

  it("maps Data Dragon fields to the dataset shape", async () => {
    const { fetch } = fakeFetch({
      Ahri: entry("Ahri", { key: "103", tags: ["Mage", "Assassin"] }),
    });
    const [ahri] = (await fetchDdragonDataset({ fetch })).champions;
    expect(ahri).toEqual({
      id: "Ahri",
      key: "103",
      name: {
        en: "Ahri",
        ko: "Ahri (ko_KR)",
        zh: "Ahri (zh_CN)",
        ja: "Ahri (ja_JP)",
        fr: "Ahri (fr_FR)",
        es: "Ahri (es_ES)",
        pt: "Ahri (pt_BR)",
        tr: "Ahri (tr_TR)",
      },
      roles: ["Mage", "Assassin"],
      resource: "Mana",
      attackRange: 550,
      icon: "Ahri.png",
    });
  });

  it("requests all 8 locales", async () => {
    const { fetch, urls } = fakeFetch({ Ahri: entry("Ahri") });
    await fetchDdragonDataset({ fetch });
    const locales = urls
      .map((url) => /\/data\/(\w+)\/champion\.json$/.exec(url)?.[1])
      .filter(Boolean)
      .sort();
    expect(locales).toEqual(Object.values(DDRAGON_LOCALE).sort());
  });

  it("falls back to the English name for a champion missing from a locale", async () => {
    const { fetch } = fakeFetch({ Ahri: entry("Ahri"), Lux: entry("Lux") }, undefined, {
      ko_KR: { Ahri: { id: "Ahri", name: "아리" } },
    });
    const { champions } = await fetchDdragonDataset({ fetch });
    expect(champions.find((c) => c.id === "Ahri")?.name.ko).toBe("아리");
    expect(champions.find((c) => c.id === "Lux")?.name.ko).toBe("Lux");
    for (const champion of champions) {
      expect(Object.keys(champion.name).sort()).toEqual([...LOCALES].sort());
    }
  });

  it.each(["", "None"])('normalizes the resource %j to "Manaless"', async (partype) => {
    const { fetch } = fakeFetch({ Belveth: entry("Belveth", { partype }) });
    const [belveth] = (await fetchDdragonDataset({ fetch })).champions;
    expect(belveth?.resource).toBe("Manaless");
  });

  it("is deterministic: output is sorted by id whatever the input order", async () => {
    const a = fakeFetch({ Zed: entry("Zed"), Ahri: entry("Ahri"), Lux: entry("Lux") });
    const b = fakeFetch({ Lux: entry("Lux"), Zed: entry("Zed"), Ahri: entry("Ahri") });
    const first = await fetchDdragonDataset({ fetch: a.fetch });
    const second = await fetchDdragonDataset({ fetch: b.fetch });
    expect(first.champions.map((c) => c.id)).toEqual(["Ahri", "Lux", "Zed"]);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });

  it("rejects a response that fails validation", async () => {
    const { fetch } = fakeFetch({ Ahri: entry("Ahri", { tags: ["Wizard"] }) });
    await expect(fetchDdragonDataset({ fetch })).rejects.toThrow();
  });

  it("rejects duplicate champion ids", async () => {
    const { fetch } = fakeFetch({ A: entry("Ahri"), B: entry("Ahri") });
    await expect(fetchDdragonDataset({ fetch })).rejects.toThrow(/Duplicate champion id/);
  });

  it("names the URL and the cause on a network failure", async () => {
    const failing = vi.fn(async () => {
      throw new TypeError("fetch failed", { cause: new Error("getaddrinfo ENOTFOUND") });
    });
    const promise = fetchDdragonDataset({ fetch: failing as unknown as typeof fetch });
    await expect(promise).rejects.toThrow(/GET .*versions\.json failed: .*ENOTFOUND/);
    await expect(promise).rejects.toMatchObject({ cause: expect.any(TypeError) });
  });

  it("fails clearly on an HTTP error", async () => {
    const failing = vi.fn(async () => new Response("", { status: 503, statusText: "Unavailable" }));
    await expect(
      fetchDdragonDataset({ fetch: failing as unknown as typeof fetch }),
    ).rejects.toThrow(/503/);
  });
});
