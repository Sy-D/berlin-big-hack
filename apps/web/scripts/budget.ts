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
  { template: "/proto/apartment", source: "proto.apartment", fixtures: false },
];
// Chunks a route imports only after it has rendered. They are not startup assets.
const deferred = ["src/chart.tsx", "src/proto/apartment/stage.ts"];
// The three.js stage of /proto/apartment has its own line, so the library cannot enter a route
// budget unnoticed and cannot grow unnoticed either.
const lazyChunks = [
  {
    name: "3D stage",
    key: "src/proto/apartment/stage.ts",
    route: "/proto/apartment",
    max: 150_000,
  },
];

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
      if (deferred.includes(dependency)) continue;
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

function staticAssets(key: string, assets = new Set<string>()) {
  const chunk = manifest[key];
  if (!chunk) throw new Error(`Missing manifest entry ${key}`);
  if (assets.has(chunk.file)) return assets;
  assets.add(chunk.file);
  for (const dependency of chunk.imports) staticAssets(dependency, assets);
  return assets;
}

for (const { name, key, route: template, max } of lazyChunks) {
  const route = routes.find((candidate) => candidate.template === template);
  if (!route) throw new Error(`Missing route ${template} for lazy chunk ${key}`);
  const startup = startupAssets(route, false);
  const actual = bytes(
    [...staticAssets(key)].filter((file) => !startup.has(file)),
    ".js",
  );
  process.stdout.write(`${template} ${name} lazy JS: ${actual} / ${max} Brotli bytes\n`);
  if (actual > max) process.exitCode = 1;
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
