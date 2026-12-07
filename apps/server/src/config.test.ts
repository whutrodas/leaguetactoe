import { describe, expect, it } from "vitest";
import { DEFAULT_CORS_ORIGINS, DEFAULT_PORT, loadConfig } from "./config.js";

describe("loadConfig", () => {
  it("uses defaults when nothing is set", () => {
    expect(loadConfig({})).toEqual({
      port: DEFAULT_PORT,
      host: "0.0.0.0",
      corsOrigins: DEFAULT_CORS_ORIGINS,
      trustProxy: false,
    });
  });

  it("reads PORT, HOST and CORS_ORIGINS", () => {
    expect(
      loadConfig({
        PORT: "8080",
        HOST: "127.0.0.1",
        CORS_ORIGINS: "https://a.example, https://b.example ,",
        TRUST_PROXY: "true",
      }),
    ).toEqual({
      port: 8080,
      host: "127.0.0.1",
      corsOrigins: ["https://a.example", "https://b.example"],
      trustProxy: true,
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

  it("rejects an empty origin list", () => {
    expect(() => loadConfig({ CORS_ORIGINS: " , " })).toThrow(/CORS_ORIGINS/);
  });
});
