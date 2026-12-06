import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { ChampionSchema, NAMESPACED_ID, type Champion } from "../schema/index.js";
import { buildProPlayCategories, proPlayTags } from "./categories.js";
import {
  fetchProPlayDataset,
  latestFinishedWorldsYear,
  normalizeChampionName,
  parseLastYear,
  worldsPagePrefix,
} from "./fetch.js";
import {
  CARGO_PAGE_LIMIT,
  createCargoClient,
  USER_AGENT,
  parseRetryAfter,
  type CargoCache,
  type CargoClient,
  type CargoRow,
} from "./leaguepedia.js";
import { parseProPlayers } from "./players.js";
import { ProPlayDatasetSchema } from "./schema.js";

const rows = (...champions: string[]) =>
  Response.json({ cargoquery: champions.map((Champion) => ({ title: { Champion } })) });

/** A fetch returning the given responses in order, then repeating the last one. */
function sequence(...responses: (() => Response | Promise<Response>)[]) {
  let i = 0;
  const impl = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => {
    const next = responses[Math.min(i++, responses.length - 1)]!;
    return next();
  });
  return { fetch: impl as unknown as typeof fetch, calls: impl };
}

const noSleep = async () => {};

describe("createCargoClient", () => {
  it("returns the rows of a query and sends the query as URL parameters", async () => {
    const { fetch, calls } = sequence(() => rows("Ahri", "Lux"));
    const client = createCargoClient({ fetch, sleep: noSleep, delayMs: 0 });
    const result = await client.query({ tables: "ScoreboardPlayers", fields: "Champion" });
    expect(result).toEqual([{ Champion: "Ahri" }, { Champion: "Lux" }]);
    const url = new URL(String(calls.mock.calls[0]![0]));
    expect(url.searchParams.get("action")).toBe("cargoquery");
    expect(url.searchParams.get("tables")).toBe("ScoreboardPlayers");
    expect(url.searchParams.get("limit")).toBe(String(CARGO_PAGE_LIMIT));
    expect(calls.mock.calls[0]![1]).toMatchObject({
      headers: { "User-Agent": USER_AGENT },
    });
  });

  it("caches answers, so the same query costs one request", async () => {
    const store = new Map<string, string>();
    const cache: CargoCache = {
      get: async (key) => store.get(key),
      set: async (key, value) => void store.set(key, value),
    };
    const { fetch, calls } = sequence(() => rows("Ahri"));
    const client = createCargoClient({ fetch, sleep: noSleep, delayMs: 0, cache });
    await client.query({ fields: "Champion" });
    await client.query({ fields: "Champion" });
    expect(calls).toHaveBeenCalledTimes(1);
    expect(store.size).toBe(1);
  });

  it("waits between requests", async () => {
    const sleep = vi.fn(async (_ms: number) => {});
    const { fetch } = sequence(() => rows("Ahri"));
    const client = createCargoClient({ fetch, sleep, delayMs: 1_000_000 });
    await client.query({ fields: "a" });
    await client.query({ fields: "b" });
    expect(sleep).toHaveBeenCalled();
    expect(Math.max(...sleep.mock.calls.map((call) => Number(call[0])))).toBeGreaterThan(900_000);
  });

  it("retries a rate limit with growing waits, then succeeds", async () => {
    const limited = () => Response.json({ error: { code: "ratelimited", info: "slow down" } });
    const { fetch, calls } = sequence(limited, limited, () => rows("Ahri"));
    const waits: number[] = [];
    const client = createCargoClient({
      fetch,
      sleep: async (ms) => void waits.push(ms),
      delayMs: 10,
    });
    expect(await client.query({ fields: "Champion" })).toEqual([{ Champion: "Ahri" }]);
    expect(calls).toHaveBeenCalledTimes(3);
    const backoffs = waits.filter((ms) => ms >= 20);
    expect(backoffs).toEqual([20, 40]);
  });

  it("caps the growing wait when the server gives no Retry-After", async () => {
    const limited = () => new Response("", { status: 503, statusText: "Unavailable" });
    const { fetch } = sequence(limited, limited, limited, limited, () => rows("Ahri"));
    const waits: number[] = [];
    const client = createCargoClient({
      fetch,
      sleep: async (ms) => void waits.push(ms),
      delayMs: 10,
      maxRetryWaitMs: 50,
    });
    await client.query({ fields: "Champion" });
    expect(waits.filter((ms) => ms >= 20)).toEqual([20, 40, 50, 50]);
  });

  it("gives up after the retries, naming the URL", async () => {
    const limited = () => Response.json({ error: { code: "ratelimited" } });
    const { fetch, calls } = sequence(limited);
    const client = createCargoClient({ fetch, sleep: noSleep, delayMs: 0, maxRetries: 2 });
    await expect(client.query({ fields: "Champion" })).rejects.toThrow(/ratelimited.*api\.php/);
    expect(calls).toHaveBeenCalledTimes(3);
  });

  it("does not retry other API errors", async () => {
    const { fetch, calls } = sequence(() =>
      Response.json({ error: { code: "internal_api_error_MWException", info: "bad query" } }),
    );
    const client = createCargoClient({ fetch, sleep: noSleep, delayMs: 0 });
    await expect(client.query({ fields: "x" })).rejects.toThrow(/bad query/);
    expect(calls).toHaveBeenCalledTimes(1);
  });

  it("retries server errors and network failures", async () => {
    const { fetch, calls } = sequence(
      () => new Response("", { status: 503, statusText: "Unavailable" }),
      () => {
        throw new TypeError("fetch failed", { cause: new Error("ECONNRESET") });
      },
      () => rows("Ahri"),
    );
    const client = createCargoClient({ fetch, sleep: noSleep, delayMs: 0 });
    expect(await client.query({ fields: "Champion" })).toHaveLength(1);
    expect(calls).toHaveBeenCalledTimes(3);
  });

  it("logs each request, retry and cache hit and keeps totals", async () => {
    const store = new Map<string, string>();
    const cache: CargoCache = {
      get: async (key) => store.get(key),
      set: async (key, value) => void store.set(key, value),
    };
    const limited = () => Response.json({ error: { code: "ratelimited" } });
    const { fetch } = sequence(limited, () => rows("Ahri"));
    const lines: string[] = [];
    const client = createCargoClient({
      fetch,
      sleep: noSleep,
      delayMs: 1000,
      cache,
      log: (line) => lines.push(line),
    });
    await client.query({ fields: "Champion" });
    await client.query({ fields: "Champion" });
    expect(lines).toEqual([
      expect.stringMatching(/^Champion offset 0: ratelimited: .* retrying in 2s$/),
      expect.stringMatching(/^Champion offset 0: 1 rows in \d+\.\ds$/),
      "Champion offset 0: from cache",
    ]);
    expect(client.stats).toMatchObject({
      requests: 2,
      retries: 1,
      cacheHits: 1,
      retryWaitMs: 2000,
    });
  });

  it("waits as long as Retry-After says instead of the growing wait", async () => {
    const limited = () =>
      Response.json({ error: { code: "ratelimited" } }, { headers: { "Retry-After": "7" } });
    const { fetch, calls } = sequence(limited, () => rows("Ahri"));
    const waits: number[] = [];
    const client = createCargoClient({
      fetch,
      sleep: async (ms) => void waits.push(ms),
      delayMs: 10,
    });
    expect(await client.query({ fields: "Champion" })).toHaveLength(1);
    expect(calls).toHaveBeenCalledTimes(2);
    expect(waits).toEqual([7000]);
  });

  it("never waits less than the request gap, even if Retry-After says 0", async () => {
    const limited = () =>
      new Response("", { status: 429, statusText: "Too Many", headers: { "Retry-After": "0" } });
    const { fetch } = sequence(limited, () => rows("Ahri"));
    const waits: number[] = [];
    const client = createCargoClient({
      fetch,
      sleep: async (ms) => void waits.push(ms),
      delayMs: 10,
    });
    await client.query({ fields: "Champion" });
    expect(waits).toEqual([10]);
  });

  it("pages through long answers with offsets until a short page", async () => {
    const full = Array.from({ length: CARGO_PAGE_LIMIT }, (_, i) => `Champ${i}`);
    const { fetch, calls } = sequence(
      () => rows(...full),
      () => rows(...full),
      () => rows("Last"),
    );
    const client = createCargoClient({ fetch, sleep: noSleep, delayMs: 0 });
    const result = await client.query({ fields: "Champion" });
    expect(result).toHaveLength(2 * CARGO_PAGE_LIMIT + 1);
    expect(result.at(-1)).toEqual({ Champion: "Last" });
    const offsets = calls.mock.calls.map((call) =>
      new URL(String(call[0])).searchParams.get("offset"),
    );
    expect(offsets).toEqual(["0", String(CARGO_PAGE_LIMIT), String(2 * CARGO_PAGE_LIMIT)]);
  });

  it("stops one request after an exactly full page", async () => {
    const full = Array.from({ length: CARGO_PAGE_LIMIT }, (_, i) => `Champ${i}`);
    const { fetch, calls } = sequence(
      () => rows(...full),
      () => rows(),
    );
    const client = createCargoClient({ fetch, sleep: noSleep, delayMs: 0 });
    expect(await client.query({ fields: "Champion" })).toHaveLength(CARGO_PAGE_LIMIT);
    expect(calls).toHaveBeenCalledTimes(2);
  });

  it("fails instead of paging forever", async () => {
    const full = Array.from({ length: CARGO_PAGE_LIMIT }, (_, i) => `Champ${i}`);
    const { fetch, calls } = sequence(() => rows(...full));
    const client = createCargoClient({ fetch, sleep: noSleep, delayMs: 0, maxPages: 3 });
    await expect(client.query({ fields: "Champion" })).rejects.toThrow(/more than 3 pages/);
    expect(calls).toHaveBeenCalledTimes(3);
  });
});

describe("parseLastYear", () => {
  const now = new Date("2026-12-06T12:00:00Z");

  it("defaults to the latest finished Worlds, so it moves forward on its own", () => {
    expect(parseLastYear([], now)).toBe(2026);
    expect(parseLastYear(["--refresh"], new Date("2027-01-02T12:00:00Z"))).toBe(2026);
    expect(parseLastYear([], new Date("2027-10-20T12:00:00Z"))).toBe(2026);
    expect(parseLastYear([], new Date("2027-12-01T12:00:00Z"))).toBe(2027);
  });

  it("counts a Worlds as finished from December of its year", () => {
    expect(latestFinishedWorldsYear(new Date("2026-11-30T12:00:00Z"))).toBe(2025);
    expect(latestFinishedWorldsYear(new Date("2026-12-01T12:00:00Z"))).toBe(2026);
  });

  it("reads --last-year=<year>", () => {
    expect(parseLastYear(["--refresh", "--last-year=2023"], now)).toBe(2023);
    expect(parseLastYear(["--last-year=2011"], now)).toBe(2011);
  });

  it.each([
    "--last-year=",
    "--last-year",
    "--last-year=abc",
    "--last-year=2010",
    "--last-year=2027",
    "--last-year=2023.5",
    "--last-year= 2023",
  ])("rejects %s", (arg) => {
    expect(() => parseLastYear([arg], now)).toThrow(/--last-year must be a year from 2011 to 2026/);
  });
});

describe("parseRetryAfter", () => {
  const now = Date.parse("2026-12-06T12:00:00Z");
  it.each([
    [null, undefined],
    ["", undefined],
    ["soon", undefined],
    ["5", 5000],
    ["-3", 0],
    ["Sun, 06 Dec 2026 12:00:30 GMT", 30_000],
    ["Sun, 06 Dec 2026 11:00:00 GMT", 0],
  ])("%s -> %s", (value, ms) => {
    expect(parseRetryAfter(value, now)).toBe(ms);
  });
});

describe("worldsPagePrefix and normalizeChampionName", () => {
  it.each([
    [2011, "Season 1 World Championship"],
    [2013, "Season 3 World Championship"],
    [2014, "2014 Season World Championship"],
    [2023, "2023 Season World Championship"],
  ])("year %i -> %s", (year, prefix) => {
    expect(worldsPagePrefix(year)).toBe(prefix);
  });

  it.each([
    ["Bel'Veth", "belveth"],
    ["Nunu & Willump", "nunuwillump"],
    ["Kai'Sa", "kaisa"],
  ])("%s -> %s", (name, normalized) => {
    expect(normalizeChampionName(name)).toBe(normalized);
  });
});

const champions = [
  { id: "Ahri", name: { en: "Ahri" } },
  { id: "Belveth", name: { en: "Bel'Veth" } },
  { id: "Nunu", name: { en: "Nunu & Willump" } },
  { id: "MonkeyKing", name: { en: "Wukong" } },
  { id: "KSante", name: { en: "K'Sante" } },
];

describe("fetchProPlayDataset", () => {
  /** A fake client: `games` rows for the ScoreboardGames query, `picks` (MatchId -> champions) for the other. */
  function fakeClient(
    games: { OverviewPage: string; MatchId: string; PlayedAt: string }[],
    picks: Record<string, string[]>,
  ) {
    const queries: Record<string, string>[] = [];
    const client: CargoClient = {
      async query(params) {
        queries.push(params);
        if (params.tables === "ScoreboardGames") return games;
        const result: CargoRow[] = [];
        for (const [MatchId, names] of Object.entries(picks)) {
          if (!params.where?.includes(`'${MatchId}'`)) continue;
          for (const Champion of names) result.push({ MatchId, Champion });
        }
        return result;
      },
    };
    return { client, queries };
  }

  const game = (year: number, matchId: string, date: string, sub = "Main Event") => ({
    OverviewPage: `${worldsPagePrefix(year)}/${sub}`,
    MatchId: matchId,
    PlayedAt: date,
  });

  it("takes the last match of each of the three years as its final", async () => {
    const { client, queries } = fakeClient(
      [
        game(2024, "m24-semi", "2024-10-27 08:00:00"),
        game(2024, "m24-final", "2024-11-02 08:00:00"),
        game(2025, "m25-final", "2025-11-09 08:00:00"),
        game(2025, "m25-playin", "2025-09-30 08:00:00", "Play-In"),
        game(2026, "m26-final", "2026-11-08 08:00:00"),
      ],
      {
        "m24-semi": ["Belveth"],
        "m24-final": ["Ahri", "Wukong"],
        "m25-final": ["Nunu & Willump", "K'Sante"],
        "m26-final": ["Ahri"],
      },
    );
    const dataset = await fetchProPlayDataset({ client, champions, lastYear: 2026 });
    expect(dataset).toEqual({
      worldsFinals: [
        { year: 2024, championIds: ["Ahri", "MonkeyKing"] },
        { year: 2025, championIds: ["KSante", "Nunu"] },
        { year: 2026, championIds: ["Ahri"] },
      ],
    });
    expect(queries).toHaveLength(2);
    expect(queries[0]).toMatchObject({
      tables: "ScoreboardGames",
      where: [2024, 2025, 2026]
        .map((year) => `OverviewPage LIKE '${worldsPagePrefix(year)}%'`)
        .join(" OR "),
    });
    expect(queries[1]?.where).toBe("MatchId IN ('m24-final','m25-final','m26-final')");
  });

  it("includes every game of the final series, not only the last game", async () => {
    const queries: Record<string, string>[] = [];
    const client: CargoClient = {
      async query(params) {
        queries.push(params);
        if (params.tables === "ScoreboardGames") {
          return [1, 2, 3].map((n) => ({
            OverviewPage: "Season 1 World Championship",
            MatchId: "final",
            PlayedAt: `2011-06-20 0${n}:00:00`,
          }));
        }
        // One row per game and champion, as Leaguepedia has them; grouping is the server's job.
        return [
          { MatchId: "final", Champion: "Ahri" },
          { MatchId: "final", Champion: "Wukong" },
          { MatchId: "final", Champion: "K'Sante" },
        ];
      },
    };
    const dataset = await fetchProPlayDataset({ client, champions, lastYear: 2011 });
    expect(queries[1]).toMatchObject({
      tables: "ScoreboardPlayers",
      where: "MatchId IN ('final')",
      group_by: "MatchId,Champion",
    });
    expect(dataset.worldsFinals).toEqual([
      { year: 2011, championIds: ["Ahri", "KSante", "MonkeyKing"] },
    ]);
  });

  it("reuses finals it already has and asks only for missing years", async () => {
    const { client, queries } = fakeClient([game(2026, "m26", "2026-11-08 08:00:00")], {
      m26: ["Ahri"],
    });
    const previous = ProPlayDatasetSchema.parse({
      worldsFinals: [
        { year: 2023, championIds: ["Nunu"] },
        { year: 2024, championIds: ["Belveth"] },
        { year: 2025, championIds: ["KSante"] },
      ],
    });
    const dataset = await fetchProPlayDataset({ client, champions, lastYear: 2026, previous });
    expect(queries[0]?.where).toBe(`OverviewPage LIKE '${worldsPagePrefix(2026)}%'`);
    expect(dataset.worldsFinals).toEqual([
      { year: 2024, championIds: ["Belveth"] },
      { year: 2025, championIds: ["KSante"] },
      { year: 2026, championIds: ["Ahri"] },
    ]);
  });

  it("makes no requests when every final is already known", async () => {
    const { client, queries } = fakeClient([], {});
    const previous = ProPlayDatasetSchema.parse({
      worldsFinals: [2024, 2025, 2026].map((year) => ({ year, championIds: ["Ahri"] })),
    });
    const dataset = await fetchProPlayDataset({ client, champions, lastYear: 2026, previous });
    expect(queries).toEqual([]);
    expect(dataset).toEqual(previous);
  });

  it("fails if a year has no games", async () => {
    const { client } = fakeClient([game(2026, "m26", "2026-11-08 08:00:00")], { m26: ["Ahri"] });
    await expect(fetchProPlayDataset({ client, champions, lastYear: 2026 })).rejects.toThrow(
      /No Worlds games found on Leaguepedia for 2024, 2025/,
    );
  });

  it("fails listing every champion name with no Data Dragon match", async () => {
    const { client } = fakeClient(
      [
        game(2011, "z", "2011-06-20 08:00:00"),
        game(2012, "a", "2012-10-13 08:00:00"),
        game(2013, "b", "2013-10-04 08:00:00"),
      ],
      { a: ["Ahri", "Zzz"], b: ["Yyy"] },
    );
    await expect(fetchProPlayDataset({ client, champions, lastYear: 2013 })).rejects.toThrow(
      /no Data Dragon match: Yyy, Zzz/,
    );
  });

  it("never asks for a year before the first Worlds", async () => {
    const { client, queries } = fakeClient([game(2011, "a", "2011-06-20 08:00:00")], {
      a: ["Ahri"],
    });
    const dataset = await fetchProPlayDataset({ client, champions, lastYear: 2011 });
    expect(dataset.worldsFinals.map((f) => f.year)).toEqual([2011]);
    expect(queries[0]?.where).toBe("OverviewPage LIKE 'Season 1 World Championship%'");
  });
});

describe("parseProPlayers", () => {
  it("resolves champion names and ids, sorted", () => {
    const yaml = '- { slug: faker, name: Faker, champions: [Wukong, ahri, "K\'Sante", Belveth] }';
    expect(parseProPlayers(yaml, champions)).toEqual([
      { slug: "faker", name: "Faker", championIds: ["Ahri", "Belveth", "KSante", "MonkeyKing"] },
    ]);
  });

  it("fails listing unknown and repeated champions", () => {
    const yaml = [
      "- { slug: a, name: A, champions: [Ahri, Zzz] }",
      "- { slug: b, name: B, champions: [Wukong, MonkeyKing] }",
    ].join("\n");
    expect(() => parseProPlayers(yaml, champions)).toThrow(
      /a: unknown champion "Zzz"; b: "MonkeyKing" is listed twice/,
    );
  });

  it("rejects duplicate slugs and empty lists", () => {
    expect(() =>
      parseProPlayers(
        "- { slug: a, name: A, champions: [Ahri] }\n- { slug: a, name: B, champions: [Ahri] }",
        champions,
      ),
    ).toThrow(/Duplicate player slug/);
    expect(() => parseProPlayers("- { slug: a, name: A, champions: [] }", champions)).toThrow();
  });
});

describe("pro-play tags and categories", () => {
  const dataset = ProPlayDatasetSchema.parse({
    worldsFinals: [
      { year: 2025, championIds: ["Ahri", "Lux"] },
      { year: 2026, championIds: ["Ahri"] },
    ],
  });
  const players = [{ slug: "faker", name: "Faker", championIds: ["Ahri", "Zed"] }];

  it("tags each champion with its Worlds finals and players", () => {
    expect(proPlayTags(dataset, players)).toEqual({
      Ahri: ["pro:worlds-final:2025", "pro:worlds-final:2026", "pro:player:faker"],
      Lux: ["pro:worlds-final:2025"],
      Zed: ["pro:player:faker"],
    });
  });

  it("builds one pro-play category per final and player", () => {
    const categories = buildProPlayCategories(dataset, players);
    expect(categories.map((c) => c.id)).toEqual([
      "pro:worlds-final:2025",
      "pro:worlds-final:2026",
      "pro:player:faker",
    ]);
    expect(categories.every((c) => c.family === "pro-play")).toBe(true);
    expect(categories[0]?.labelKey).toBe("category.pro.worlds-final.2025");
    expect(categories[2]?.labelKey).toBe("category.pro.player.faker");
    const ahri = ChampionSchema.parse({
      id: "Ahri",
      name: { en: "Ahri" },
      roles: ["Mage"],
      resource: "Mana",
      attackRange: 550,
      releaseYear: 2011,
      icon: "Ahri.png",
      tags: proPlayTags(dataset, players).Ahri,
    });
    expect(categories.map((c) => c.predicate(ahri))).toEqual([true, true, true]);
    expect(categories[0]?.predicate({ ...ahri, tags: [] })).toBe(false);
  });

  it("rejects duplicate finals", () => {
    expect(
      ProPlayDatasetSchema.safeParse({
        worldsFinals: [
          { year: 2025, championIds: ["Ahri"] },
          { year: 2025, championIds: ["Lux"] },
        ],
      }).success,
    ).toBe(false);
  });
});

describe("pro-players.yaml and pro-play.json", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  const ddragon = (
    JSON.parse(read("../../data/ddragon-champions.json")) as {
      champions: { id: string; name: { en: string } }[];
    }
  ).champions;
  const realIds = new Set(ddragon.map((c) => c.id));
  const players = parseProPlayers(read("../../data/pro-players.yaml"), ddragon);
  const dataset = ProPlayDatasetSchema.parse(JSON.parse(read("../../data/pro-play.json")));

  it("has players whose names all resolve to real champions", () => {
    expect(players.length).toBeGreaterThan(0);
    expect(players.find((p) => p.slug === "faker")?.championIds).toEqual(
      expect.arrayContaining(["Azir", "Ahri", "Orianna"].filter((id) => realIds.has(id))),
    );
  });

  it("has three consecutive Worlds finals, all naming real champions", () => {
    const years = dataset.worldsFinals.map((f) => f.year);
    expect(years).toHaveLength(3);
    expect(years).toEqual([years[0], years[0]! + 1, years[0]! + 2]);
    for (const { year, championIds } of dataset.worldsFinals) {
      for (const id of championIds) expect(realIds.has(id), `${year}: ${id}`).toBe(true);
    }
  });

  it("produces valid tags and categories with at least one champion each", () => {
    const tags = proPlayTags(dataset, players);
    const all = [...realIds].map((id): Champion =>
      ChampionSchema.parse({
        id,
        name: { en: id },
        roles: ["Mage"],
        resource: "Mana",
        attackRange: 550,
        releaseYear: 2011,
        icon: `${id}.png`,
        tags: tags[id] ?? [],
      }),
    );
    for (const list of Object.values(tags)) {
      expect(list.every((tag) => NAMESPACED_ID.test(tag))).toBe(true);
    }
    for (const category of buildProPlayCategories(dataset, players)) {
      expect(all.some(category.predicate), category.id).toBe(true);
    }
  });
});
