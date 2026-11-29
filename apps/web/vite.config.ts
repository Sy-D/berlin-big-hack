import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import { redact } from "@tanstack/redact/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { z } from "zod";

const apiTarget = `http://127.0.0.1:${process.env.PORT ?? "3000"}`;
const apiRoutes = ["/api", "/auth", "/guest", "/ops", "/tech"];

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
    proxy: Object.fromEntries(apiRoutes.map((route) => [route, { target: apiTarget, ws: true }])),
  },
  build: { manifest: true },
});
