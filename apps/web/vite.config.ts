import babel from "@rolldown/plugin-babel";
import stylex from "@stylexjs/unplugin/vite";
import { redact } from "@tanstack/redact/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { z } from "zod";

const renderer = z.enum(["redact", "react-dom"]).default("redact").parse(process.env.RENDERER);

export default defineConfig({
  envPrefix: "VITE_PUBLIC_",
  define: { webRenderer: JSON.stringify(renderer) },
  plugins: [
    tanstackRouter({
      target: "react",
      autoCodeSplitting: true,
      quoteStyle: "double",
      semicolons: true,
    }),
    stylex({ runtimeInjection: false, devMode: "css-only" }),
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    renderer === "redact" && redact(),
  ],
  build: { manifest: true },
});
