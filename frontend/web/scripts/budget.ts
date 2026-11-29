import { readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { brotliCompressSync } from "node:zlib";
import { z } from "zod";

const output = "dist";
const outputRoot = resolve(output);

// Manifest entries name files inside dist/. Refuse anything that would resolve outside it, so a tampered
// manifest cannot make this script read arbitrary files.
function distFile(file: string) {
  const path = resolve(outputRoot, file);
  const inside = relative(outputRoot, path);
  if (inside === "" || inside.startsWith("..") || resolve(outputRoot, inside) !== path) {
    throw new Error(`Manifest file outside dist: ${file}`);
  }
  return path;
}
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
  { template: "/app", source: "app", fixtures: false },
  { template: "/caretaker", source: "caretaker", fixtures: false },
  { template: "/units", source: "units.index", fixtures: true },
  { template: "/units/$unitId", source: "units.$unitId", fixtures: true },
  { template: "/proto/explore", source: "proto.explore", fixtures: false },
];

const EXPLORER_LAZY = new Set([
  "src/explore/map-scene.ts",
  "src/explore/closeup-scene.ts",
  "src/explore/card-button.tsx",
]);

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
      if (dependency === "src/chart.tsx") continue;
      // Owner decision (PR #59, see docs/gates.md): the landing page loads its 3D scene at once when WebGL 2 is
      // available and shows a still otherwise. Skipping this one module also skips the chunks only it pulls in
      // (three.js with GLTFLoader, the demo building layout). No other scene is exempt.
      // The caretaker dashboard draws its buildings with the same scene module, so the same exemption applies.
      if (dependency === "src/landing/scene.ts") continue;
      // Owner decision (PR #63, see docs/gates.md): the explorer's map (MapLibre), its close-up scene and its hover
      // cards load after the page is up, each behind a layer or button that already works.
      if (EXPLORER_LAZY.has(dependency)) continue;
      if (routeChunks.has(dependency) && (routeOnly || dependency !== component)) continue;
      if ((routeOnly || !route.fixtures) && dependency === "../packages/shared/src/fixtures.ts")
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
      size = brotliCompressSync(readFileSync(distFile(file))).byteLength;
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
