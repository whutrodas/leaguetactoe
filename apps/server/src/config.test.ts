import { describe, expect, it } from "vitest";
import { DEFAULT_CORS_ORIGINS, DEFAULT_PORT, loadConfig } from "./config.js";
import { CREATE_LIMIT } from "./lobby/handlers.js";

describe("loadConfig", () => {
  it("uses defaults when nothing is set", () => {
    expect(loadConfig({})).toEqual({
      port: DEFAULT_PORT,
      host: "0.0.0.0",
      corsOrigins: DEFAULT_CORS_ORIGINS,
      trustProxy: 0,
      createLimit: CREATE_LIMIT,
      redisUrl: undefined,
    });
  });

  it("reads every setting", () => {
    expect(
      loadConfig({
        PORT: "8080",
        HOST: "127.0.0.1",
        CORS_ORIGINS: "https://a.example, https://b.example ,",
        TRUST_PROXY: "true",
        LOBBY_CREATE_LIMIT: "50",
        REDIS_URL: "redis://cache:6379",
      }),
    ).toEqual({
      port: 8080,
      host: "127.0.0.1",
      corsOrigins: ["https://a.example", "https://b.example"],
      trustProxy: 1,
      createLimit: 50,
      redisUrl: "redis://cache:6379",
    });
  });

  it("allows port 0 for a free port", () => {
    expect(loadConfig({ PORT: "0" }).port).toBe(0);
  });

  it.each(["abc", "-1", "70000", "80.5"])("rejects PORT=%s", (port) => {
    expect(() => loadConfig({ PORT: port })).toThrow(/PORT/);
  });

  it.each([
    ["false", 0],
    ["TRUE", 1],
    ["2", 2],
  ])("reads TRUST_PROXY=%s as %i proxies", (value, proxies) => {
    expect(loadConfig({ TRUST_PROXY: value }).trustProxy).toBe(proxies);
  });

  it.each(["yes", "-1", "1.5"])("rejects TRUST_PROXY=%s", (value) => {
    expect(() => loadConfig({ TRUST_PROXY: value })).toThrow(/TRUST_PROXY/);
  });

  it.each(["0", "-1", "abc", "2.5"])("rejects LOBBY_CREATE_LIMIT=%s", (limit) => {
    expect(() => loadConfig({ LOBBY_CREATE_LIMIT: limit })).toThrow(/LOBBY_CREATE_LIMIT/);
  });

  it("rejects a REDIS_URL that isn't a redis:// address, without printing it", () => {
    expect(() => loadConfig({ REDIS_URL: "cache:6379" })).toThrow(/REDIS_URL/);
    expect(() => loadConfig({ REDIS_URL: "secret@cache" })).not.toThrow(/secret/);
  });

  it("rejects an empty origin list", () => {
    expect(() => loadConfig({ CORS_ORIGINS: " , " })).toThrow(/CORS_ORIGINS/);
  });
});
