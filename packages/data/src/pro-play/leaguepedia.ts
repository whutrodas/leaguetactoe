import { CargoResponseSchema } from "./schema.js";

const API_URL = "https://lol.fandom.com/api.php";

/** Names this tool and where to reach its maintainers, as MediaWiki's API etiquette asks. */
export const USER_AGENT =
  "leaguetactoe-data-fetch/0.1 (+https://github.com/whutrodas/leaguetactoe)";

/** Where raw API responses are kept between runs, so re-running costs no requests. */
export interface CargoCache {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<void>;
}

export interface CargoClientOptions {
  /** Injectable for tests. Defaults to the global fetch. */
  fetch?: typeof fetch;
  /** Injectable for tests. Defaults to setTimeout. */
  sleep?: (ms: number) => Promise<void>;
  cache?: CargoCache;
  /**
   * Minimum gap between requests that reach the network. Default 10000: Fandom
   * lets a quick burst through and then throttles, so a steady pace is faster
   * overall than bursting and backing off.
   */
  delayMs?: number;
  /** Retries after a rate limit or server error. Default 6. */
  maxRetries?: number;
  /**
   * Longest wait before a retry when the server gives no Retry-After. Waits
   * start at twice the gap and double up to this. Default 60000.
   */
  maxRetryWaitMs?: number;
  /** Most pages one query may span before we assume something is wrong. Default 50. */
  maxPages?: number;
  /** Called with one line per request, retry and cache hit, to see where the time goes. */
  log?: (line: string) => void;
}

/** Running totals, to see where a run's time went. */
export interface CargoClientStats {
  /** Requests that reached the network, retries included. */
  requests: number;
  /** Requests that failed and were retried. */
  retries: number;
  /** Pages answered from the cache. */
  cacheHits: number;
  /** Time spent waiting for Leaguepedia to answer. */
  responseMs: number;
  /** Time spent in the gap between requests. */
  gapMs: number;
  /** Time spent waiting before retries (Retry-After or growing waits). */
  retryWaitMs: number;
}

export type CargoRow = Record<string, string | null>;

/** Rows per request, the most Leaguepedia gives anonymous clients. Longer answers are paged. */
export const CARGO_PAGE_LIMIT = 500;

/**
 * Milliseconds to wait from a Retry-After header, which is either a number of
 * seconds or an HTTP date. Undefined when the header is missing or unreadable.
 */
export function parseRetryAfter(value: string | null, now = Date.now()): number | undefined {
  if (value === null || value.trim() === "") return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, date - now);
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * A small client for Leaguepedia's Cargo API. Requests go one at a time with a
 * pause between them, rate-limit and server errors are retried (after the
 * server's Retry-After when it sends one, otherwise with a growing wait), long
 * answers are fetched page by page, and successful pages are cached by URL.
 */
export function createCargoClient(options: CargoClientOptions = {}) {
  const fetchFn = options.fetch ?? fetch;
  const sleep = options.sleep ?? defaultSleep;
  const delayMs = options.delayMs ?? 10_000;
  const maxRetryWaitMs = options.maxRetryWaitMs ?? 60_000;
  const maxRetries = options.maxRetries ?? 6;
  const maxPages = options.maxPages ?? 50;
  const log = options.log ?? (() => {});
  const stats: CargoClientStats = {
    requests: 0,
    retries: 0,
    cacheHits: 0,
    responseMs: 0,
    gapMs: 0,
    retryWaitMs: 0,
  };
  let lastRequestAt = 0;
  let queue: Promise<unknown> = Promise.resolve();

  async function request(url: string, label: string): Promise<string> {
    for (let attempt = 0; ; attempt++) {
      const wait = lastRequestAt + delayMs - Date.now();
      if (wait > 0) {
        stats.gapMs += wait;
        await sleep(wait);
      }
      lastRequestAt = Date.now();
      stats.requests++;
      const startedAt = Date.now();
      const took = () => {
        const ms = Date.now() - startedAt;
        stats.responseMs += ms;
        return `${(ms / 1000).toFixed(1)}s`;
      };

      let retryable: boolean;
      let problem: string;
      let retryAfterMs: number | undefined;
      try {
        const response = await fetchFn(url, {
          headers: { "User-Agent": USER_AGENT },
        });
        const text = await response.text();
        retryAfterMs = parseRetryAfter(response.headers.get("Retry-After"));
        if (response.ok) {
          const parsed = CargoResponseSchema.parse(JSON.parse(text));
          if (!("error" in parsed)) {
            log(`${label}: ${parsed.cargoquery.length} rows in ${took()}`);
            return text;
          }
          problem = `${parsed.error.code}: ${parsed.error.info ?? ""}`;
          retryable = /rate/i.test(parsed.error.code);
        } else {
          problem = `${response.status} ${response.statusText}`;
          retryable = response.status === 429 || response.status >= 500;
        }
      } catch (error) {
        const reason = error instanceof Error ? (error.cause ?? error.message) : error;
        problem = String(reason);
        retryable = true;
      }
      const elapsed = took();
      if (!retryable || attempt >= maxRetries) {
        log(`${label}: failed after ${elapsed}: ${problem}`);
        throw new Error(`Leaguepedia request failed: ${problem} (${url})`);
      }
      const retryWait =
        retryAfterMs === undefined
          ? Math.min(delayMs * 2 ** (attempt + 1), Math.max(maxRetryWaitMs, delayMs))
          : Math.max(retryAfterMs, delayMs);
      log(
        `${label}: ${problem} after ${elapsed}; retrying in ${(retryWait / 1000).toFixed(0)}s` +
          (retryAfterMs === undefined ? "" : " (Retry-After)"),
      );
      stats.retries++;
      stats.retryWaitMs += retryWait;
      await sleep(retryWait);
      // The wait above already spaced this retry out; don't add the request gap on top.
      lastRequestAt = 0;
    }
  }

  async function page(params: Record<string, string>): Promise<CargoRow[]> {
    const search = new URLSearchParams({ action: "cargoquery", format: "json", ...params });
    search.sort();
    const url = `${API_URL}?${search}`;

    const label = `${params.fields} offset ${params.offset ?? 0}`;
    let text = await options.cache?.get(url);
    if (text === undefined) {
      text = await request(url, label);
      await options.cache?.set(url, text);
    } else {
      stats.cacheHits++;
      log(`${label}: from cache`);
    }
    const parsed = CargoResponseSchema.parse(JSON.parse(text));
    if ("error" in parsed) throw new Error(`Cached Leaguepedia error for ${url}`);
    return parsed.cargoquery.map((row) => row.title);
  }

  async function run(params: Record<string, string>): Promise<CargoRow[]> {
    const limit = Number(params.limit);
    const all: CargoRow[] = [];
    for (let pageIndex = 0; pageIndex < maxPages; pageIndex++) {
      const rows = await page({ ...params, offset: String(pageIndex * limit) });
      all.push(...rows);
      if (rows.length < limit) return all;
    }
    throw new Error(
      `Leaguepedia query spans more than ${maxPages} pages of ${limit} rows: ${JSON.stringify(params)}`,
    );
  }

  return {
    /** Running totals for this client. */
    stats,
    /**
     * Runs one Cargo query and returns every row, fetching page after page.
     * `params` are the API's own (tables, fields, where, group_by, ...). Give an
     * `order_by` that makes rows unique so pages don't overlap or skip rows.
     */
    query(params: Record<string, string>): Promise<CargoRow[]> {
      const result = queue.then(() => run({ limit: String(CARGO_PAGE_LIMIT), ...params }));
      queue = result.catch(() => undefined);
      return result;
    },
  };
}
/** What the fetcher needs from a client: just queries, so tests can pass a fake. */
export type CargoClient = Pick<ReturnType<typeof createCargoClient>, "query">;
