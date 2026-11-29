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
    proxy: Object.fromEntries(
      apiRoutes.map((route) => [
        route,
        { target: apiTarget, ws: true, headers: apiOrigin ? { origin: apiOrigin } : {} },
      ]),
    ),
  },
  build: { manifest: true },
});
