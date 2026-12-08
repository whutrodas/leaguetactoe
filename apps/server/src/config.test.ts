import { describe, expect, it } from "vitest";
import { DEFAULT_CORS_ORIGINS, DEFAULT_PORT, loadConfig } from "./config.js";
import { CREATE_LIMIT } from "./lobby/handlers.js";

describe("loadConfig", () => {
  it("uses defaults when nothing is set", () => {
    expect(loadConfig({})).toEqual({
      port: DEFAULT_PORT,
      host: "0.0.0.0",
      corsOrigins: DEFAULT_CORS_ORIGINS,
      trustProxy: false,
      createLimit: CREATE_LIMIT,
    });
  });

  it("reads PORT, HOST, CORS_ORIGINS, TRUST_PROXY and LOBBY_CREATE_LIMIT", () => {
    expect(
      loadConfig({
        PORT: "8080",
        HOST: "127.0.0.1",
        CORS_ORIGINS: "https://a.example, https://b.example ,",
        TRUST_PROXY: "true",
        LOBBY_CREATE_LIMIT: "20",
      }),
    ).toEqual({
      port: 8080,
      host: "127.0.0.1",
      corsOrigins: ["https://a.example", "https://b.example"],
      trustProxy: true,
      createLimit: 20,
    });
  });

  it("allows port 0 for a free port", () => {
    expect(loadConfig({ PORT: "0" }).port).toBe(0);
  });

  it.each(["abc", "-1", "70000", "80.5"])("rejects PORT=%s", (port) => {
    expect(() => loadConfig({ PORT: port })).toThrow(/PORT/);
  });

  it("rejects a TRUST_PROXY that is not true or false", () => {
    expect(() => loadConfig({ TRUST_PROXY: "yes" })).toThrow(/TRUST_PROXY/);
  });

  it.each(["0", "-1", "abc", "2.5"])("rejects LOBBY_CREATE_LIMIT=%s", (limit) => {
    expect(() => loadConfig({ LOBBY_CREATE_LIMIT: limit })).toThrow(/LOBBY_CREATE_LIMIT/);
  });

  it("rejects an empty origin list", () => {
    expect(() => loadConfig({ CORS_ORIGINS: " , " })).toThrow(/CORS_ORIGINS/);
  });
});
