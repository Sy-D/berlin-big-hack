import { readFileSync } from "node:fs";
import { join } from "node:path";
import { brotliCompressSync } from "node:zlib";
import { z } from "zod";

const output = "dist";
const chunkSchema = z.object({
  file: z.string(),
  imports: z.array(z.string()).default([]),
  dynamicImports: z.array(z.string()).default([]),
  css: z.array(z.string()).default([]),
});
const manifestSchema = z.record(z.string(), chunkSchema);
const manifest = manifestSchema.parse(
  JSON.parse(readFileSync(join(output, ".vite/manifest.json"), "utf8")),
);
const html = readFileSync(join(output, "index.html"), "utf8");
const preloads = Array.from(
  html.matchAll(/<link\b(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi),
  ([tag]) => tag,
).flatMap((tag) => {
  const attributes = new Map<string, string>();
  for (const [, name, doubleQuoted, singleQuoted, unquoted] of tag.matchAll(
    /\s+([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g,
  )) {
    if (name) attributes.set(name.toLowerCase(), doubleQuoted ?? singleQuoted ?? unquoted ?? "");
  }
  const rel = attributes.get("rel")?.toLowerCase().split(/\s+/) ?? [];
  const as = attributes.get("as")?.toLowerCase();
  const href = attributes.get("href");
  const affectsBudget =
    rel.includes("modulepreload") ||
    rel.includes("stylesheet") ||
    (rel.includes("preload") && (as === "script" || as === "style"));
  return affectsBudget && href?.startsWith("/") && !href.startsWith("//") ? [href.slice(1)] : [];
});

const entry = "index.html";
const routes = [
  { template: "/", source: "index", fixtures: false },
  { template: "/units", source: "units.index", fixtures: true },
  { template: "/units/$unitId", source: "units.$unitId", fixtures: true },
  { template: "/proto/landing-layers", source: "proto.landing-layers", fixtures: false },
];
// Lazy chunks load after the first view. Each gets its own budget line instead of counting as cold JS.
const lazyChunks = [
  {
    route: "/proto/landing-layers",
    name: "3D chunk JS",
    key: "src/proto/landing-layers/stage.ts",
    max: 140_000,
  },
];
const lazyKeys = new Set(["src/chart.tsx", ...lazyChunks.map(({ key }) => key)]);

function routeComponent(source: string) {
  return `src/routes/${source}.tsx?tsr-split=component`;
}

const routeChunks = new Set(routes.map(({ source }) => routeComponent(source)));
for (const key of Object.keys(manifest)) {
  if (
    key.startsWith("src/routes/") &&
    key.endsWith("?tsr-split=component") &&
    !routeChunks.has(key)
  ) {
    throw new Error(`Add budget coverage for route component ${key}`);
  }
}

function startupAssets(route: (typeof routes)[number], routeOnly: boolean) {
  const assets = new Set<string>();
  const visited = new Set<string>();
  const component = routeComponent(route.source);

  function visit(key: string) {
    if (visited.has(key)) return;
    visited.add(key);
    const chunk = manifest[key];
    if (!chunk) throw new Error(`Missing manifest entry ${key}`);
    assets.add(chunk.file);
    for (const css of chunk.css) assets.add(css);
    for (const dependency of chunk.imports) visit(dependency);
    for (const dependency of chunk.dynamicImports) {
      if (lazyKeys.has(dependency)) continue;
      if (routeChunks.has(dependency) && (routeOnly || dependency !== component)) continue;
      if ((routeOnly || !route.fixtures) && dependency === "../../packages/shared/src/fixtures.ts")
        continue;
      visit(dependency);
    }
  }

  visit(entry);
  for (const file of preloads) {
    const matching = Object.entries(manifest).find(([, chunk]) => chunk.file === file);
    if (matching) visit(matching[0]);
    else assets.add(file);
  }
  if (!routeOnly) visit(component);
  return assets;
}

const assetSizes = new Map<string, number>();
function bytes(files: Iterable<string>, extension: ".js" | ".css") {
  let total = 0;
  for (const file of files) {
    if (!file.endsWith(extension)) continue;
    let size = assetSizes.get(file);
    if (size === undefined) {
      size = brotliCompressSync(readFileSync(join(output, file))).byteLength;
      assetSizes.set(file, size);
    }
    total += size;
  }
  return total;
}

for (const route of routes) {
  const total = startupAssets(route, false);
  const shell = startupAssets(route, true);
  const startup = [...total].filter((file) => !shell.has(file));
  const limits = [
    { asset: "cold JS", actual: bytes(total, ".js"), max: 150_000 },
    { asset: "route JS", actual: bytes(startup, ".js"), max: 50_000 },
    { asset: "first-view CSS", actual: bytes(total, ".css"), max: 20_000 },
  ];
  for (const { asset, actual, max } of limits) {
    process.stdout.write(`${route.template} ${asset}: ${actual} / ${max} Brotli bytes\n`);
    if (actual > max) process.exitCode = 1;
  }
}

for (const { route: template, name, key, max } of lazyChunks) {
  const route = routes.find((candidate) => candidate.template === template);
  if (!route) throw new Error(`Missing route ${template} for lazy chunk ${key}`);
  const loaded = startupAssets(route, false);
  const files = new Set<string>();
  const visited = new Set<string>();
  const visit = (chunkKey: string) => {
    if (visited.has(chunkKey)) return;
    visited.add(chunkKey);
    const chunk = manifest[chunkKey];
    if (!chunk) throw new Error(`Missing manifest entry ${chunkKey}`);
    if (!loaded.has(chunk.file)) files.add(chunk.file);
    for (const dependency of chunk.imports) visit(dependency);
  };
  visit(key);
  const actual = bytes(files, ".js");
  process.stdout.write(`${template} ${name}: ${actual} / ${max} Brotli bytes\n`);
  if (actual > max) process.exitCode = 1;
}
