import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import { redact } from "@tanstack/redact/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin, type UserConfig } from "vite";
import { z } from "zod";

/** Sonner injects a <style> tag at runtime by default, which violates the strict CSP. We import sonner/dist/styles.css statically and no-op its injector. */
function stripSonnerStyleInjection(): Plugin {
  return {
    name: "strip-sonner-style-injection",
    transform(code, id) {
      if (!id.includes("sonner")) return null;
      if (!code.includes("function __insertCSS")) return null;
      return {
        code: code.replace(
          /function __insertCSS\([^)]*\)\s*\{[^}]*\}/,
          "function __insertCSS() {}",
        ),
        map: null,
      };
    },
  };
}

const apiTarget = `http://127.0.0.1:${process.env.PORT ?? "3000"}`;
// Only API prefixes: /ops and /tech are also page routes and must stay with Vite.
const apiRoutes = ["/api", "/auth"];
// Dev only: the API rejects non-GET requests whose Origin is not AUTH_ORIGIN (https). Vite serves http,
// so the proxy presents the configured origin. scripts/dev.ts passes AUTH_ORIGIN from the root .env.
const apiOrigin = process.env.AUTH_ORIGIN;
// The case brain (backend/case-brain) under /brain: the Hausmeister dashboard reads its tickets and event stream.
const brainTarget = process.env.CASE_BRAIN_URL ?? "http://127.0.0.1:8000";

const renderer = z.enum(["redact", "react-dom"]).default("redact").parse(process.env.RENDERER);

// Public variables come from the repository's root .env (see .env.example), like the API's.
const envDir = "../..";
// External staff links (Poppy and the case-brain dashboard) on their own origins. HTTPS, or HTTP on localhost for
// development; a bad value fails the build.
const publicOriginUrl = z
  .union([
    z.literal(""),
    z.url({ protocol: /^https$/ }),
    z.url({ protocol: /^http$/, hostname: /^(localhost|127\.0\.0\.1)$/ }),
  ])
  .optional();

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, envDir, "VITE_PUBLIC_");
  publicOriginUrl.parse(env.VITE_PUBLIC_POPPY_URL);
  publicOriginUrl.parse(env.VITE_PUBLIC_BRAIN_DASHBOARD_URL);
  const resolvedApiOrigin = apiOrigin ?? loadEnv(mode, envDir, "").AUTH_ORIGIN;

  return {
    envDir,
    envPrefix: "VITE_PUBLIC_",
    define: { webRenderer: JSON.stringify(renderer) },
    resolve: { tsconfigPaths: true },
    plugins: [
      stripSonnerStyleInjection(),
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
            {
              target: apiTarget,
              ws: true,
              headers: resolvedApiOrigin ? { origin: resolvedApiOrigin } : {},
            },
          ]),
        ),
        "/brain": {
          target: brainTarget,
          rewrite: (path: string) => path.replace(/^\/brain/, ""),
        },
      },
    },
    build: { manifest: true },
  } satisfies UserConfig;
});
