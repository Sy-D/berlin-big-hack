import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import { redact } from "@tanstack/redact/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { z } from "zod";

const apiTarget = `http://127.0.0.1:${process.env.PORT ?? "3000"}`;
// Only API prefixes: /ops and /tech are also page routes and must stay with Vite.
const apiRoutes = ["/api", "/auth"];
// Dev only: the API rejects non-GET requests whose Origin is not AUTH_ORIGIN (https). Vite serves http,
// so the proxy presents the configured origin. scripts/dev.ts passes AUTH_ORIGIN from the root .env.
const apiOrigin = process.env.AUTH_ORIGIN;
// The case brain (backend/case-brain) under /brain: the Hausmeister dashboard reads its tickets and event stream.
const brainTarget = process.env.CASE_BRAIN_URL ?? "http://127.0.0.1:8000";
// The brain's API needs its operator token. The proxy adds it on the server side, so it never reaches the bundle.
const brainToken = process.env.BRAIN_API_TOKEN;

const renderer = z.enum(["redact", "react-dom"]).default("redact").parse(process.env.RENDERER);

export default defineConfig({
  envPrefix: "VITE_PUBLIC_",
  define: { webRenderer: JSON.stringify(renderer) },
  resolve: { tsconfigPaths: true },
  plugins: [
    tanstackRouter({
      target: "react",
      autoCodeSplitting: true,
      quoteStyle: "double",
      semicolons: true,
    }),
    tailwindcss(),
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    renderer === "redact" && redact(),
  ],
  server: {
    proxy: {
      ...Object.fromEntries(
        apiRoutes.map((route) => [
          route,
          { target: apiTarget, ws: true, headers: apiOrigin ? { origin: apiOrigin } : {} },
        ]),
      ),
      "/brain": {
        target: brainTarget,
        rewrite: (path: string) => path.replace(/^\/brain/, ""),
        headers: brainToken ? { authorization: `Bearer ${brainToken}` } : {},
      },
    },
  },
  build: { manifest: true },
});
