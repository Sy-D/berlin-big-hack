import { defineConfig } from "@playwright/test";
import scaffold from "./playwright.config";

export const renderers = [
  { name: "react-dom", port: 4173 },
  { name: "redact", port: 4174 },
] as const;

export default defineConfig({
  ...scaffold,
  testMatch: "renderer.pw.ts",
  webServer: renderers.map(({ name, port }) => {
    const output = `node_modules/.cache/renderer-measure/${name}`;
    return {
      command: `RENDERER=${name} bun run build --outDir ${output} --emptyOutDir && PORT=${port} bun scripts/serve.ts ${output}`,
      url: `http://127.0.0.1:${port}/index.html`,
    };
  }),
});
