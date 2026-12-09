import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { loadEnv, type ProxyOptions } from "vite";
import { defineConfig } from "vitest/config";

/** The web app's folder, where Vite reads its `.env` files from. */
const envDir = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig(({ mode }) => {
  // `vite --mode remote` serves the local UI against a deployed server. The
  // browser talks to the dev server (same origin), which forwards game traffic
  // to DEV_PROXY_TARGET, so the server's CORS list doesn't matter.
  const target = loadEnv(mode, envDir, "").DEV_PROXY_TARGET;
  const forward = (ws: boolean): ProxyOptions => ({
    target,
    changeOrigin: true,
    ws,
    configure: (proxy) => {
      proxy.on("proxyReq", (req) => req.removeHeader("origin"));
      proxy.on("proxyReqWs", (req) => req.removeHeader("origin"));
    },
  });
  const proxy = target
    ? { "/socket.io": forward(true), "/champions": forward(false), "/health": forward(false) }
    : undefined;

  return {
    plugins: [react()],
    server: { port: 5173, proxy },
    test: { environment: "jsdom", include: ["src/**/*.test.{ts,tsx}"] },
  };
});
