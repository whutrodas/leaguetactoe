import { describe, expect, it, vi } from "vitest";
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

/** A fake fetch serving versions.json and champion.json, recording requested URLs. */
function fakeFetch(data: Record<string, unknown>, versions = ["16.2.1", "16.1.1"]) {
  const urls: string[] = [];
  const impl = vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    urls.push(url);
    if (url.endsWith("/api/versions.json")) return Response.json(versions);
    if (url.includes("/data/en_US/champion.json")) {
      return Response.json({ version: versions[0], data });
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
    expect(urls.at(-1)).toBe(
      "https://ddragon.leagueoflegends.com/cdn/16.2.1/data/en_US/champion.json",
    );
  });

  it("uses an explicit version without asking for versions.json", async () => {
    const { fetch, urls } = fakeFetch({ Ahri: entry("Ahri") });
    const dataset = await fetchDdragonDataset({ fetch, version: "16.1.1" });
    expect(dataset.version).toBe("16.1.1");
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain("/cdn/16.1.1/");
  });

  it("maps Data Dragon fields to the dataset shape", async () => {
    const { fetch } = fakeFetch({
      Ahri: entry("Ahri", { key: "103", tags: ["Mage", "Assassin"] }),
    });
    const [ahri] = (await fetchDdragonDataset({ fetch })).champions;
    expect(ahri).toEqual({
      id: "Ahri",
      key: "103",
      name: { en: "Ahri" },
      roles: ["Mage", "Assassin"],
      resource: "Mana",
      attackRange: 550,
      icon: "Ahri.png",
    });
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
