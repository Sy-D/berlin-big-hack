import { expect, test } from "bun:test";
import { MAP_UPSTREAM, type MapProxyLimits, mapProxy } from "./map-proxy";

const STAMP = "20261122_124456_pt";
const TILEJSON = JSON.stringify({ tiles: [`${MAP_UPSTREAM}/planet/${STAMP}/{z}/{x}/{y}.pbf`] });
const TYPE_OF = {
  json: "application/json",
  tile: "application/vnd.mapbox-vector-tile",
  glyphs: "application/x-protobuf",
  png: "image/png",
} as const;

/** What OpenFreeMap answers for a path, by its shape. */
function openFreeMap(path: string, tileBody: string) {
  if (path === "planet" || path === "backup_planet") return { body: TILEJSON, type: TYPE_OF.json };
  if (path.endsWith(".pbf") && path.startsWith("fonts/"))
    return { body: "glyphs", type: TYPE_OF.glyphs };
  if (path.endsWith(".pbf")) return { body: tileBody, type: TYPE_OF.tile };
  if (path.endsWith(".png")) return { body: "png", type: TYPE_OF.png };
  return { body: "{}", type: TYPE_OF.json };
}

/** A stand-in for OpenFreeMap that records each path it was asked for. `answer` overrides the normal reply. */
function upstream(
  options: { tileBody?: string; answer?: (path: string, signal: AbortSignal) => Response } = {},
) {
  const requested: string[] = [];
  const fetcher: typeof fetch = Object.assign(
    async (input: string | URL | Request, init?: RequestInit) => {
      const path = String(input).slice(MAP_UPSTREAM.length + 1);
      requested.push(decodeURI(path));
      const signal = init?.signal ?? new AbortController().signal;
      if (options.answer) return options.answer(path, signal);
      const { body, type } = openFreeMap(decodeURI(path), options.tileBody ?? "pbf-bytes");
      return new Response(body, { headers: { "Content-Type": type } });
    },
    { preconnect: fetch.preconnect },
  );
  return { requested, fetcher };
}

const LIMITS: MapProxyLimits = {
  maxBodyBytes: 256,
  maxCacheBytes: 100_000,
  timeoutMs: 1_000,
  upstreamBurst: 100,
  upstreamPerSecond: 100,
};

function tile(z: number, x: number, y: number, stamp = STAMP) {
  return `planet/${stamp}/${z}/${x}/${y}.pbf`;
}

test("a tile is fetched once, after the TileJSON that names its timestamp, then served from the cache", async () => {
  const { requested, fetcher } = upstream();
  const handle = mapProxy(fetcher, LIMITS);
  for (const _ of [1, 2]) {
    const response = await handle(tile(12, 2200, 1343));
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("pbf-bytes");
    expect(response.headers.get("content-type")).toBe(TYPE_OF.tile);
    expect(response.headers.get("cache-control")).toBe("public, max-age=604800");
  }
  expect(requested).toEqual(["planet", tile(12, 2200, 1343)]);
});

test("the style, glyphs, sprites and shaded relief pass; the font stack keeps its spaces", async () => {
  const { requested, fetcher } = upstream();
  const handle = mapProxy(fetcher, LIMITS);
  for (const path of [
    "styles/positron",
    "backup_planet",
    "fonts/Noto%20Sans%20Regular/0-255.pbf",
    "fonts/Noto%20Sans%20Bold/65280-65535.pbf",
    "sprites/ofm_f384/ofm@2x.json",
    "sprites/ofm_f384/ofm@2x.png",
    "natural_earth/ne2sr/6/63/63.png",
  ]) {
    expect((await handle(path)).status).toBe(200);
  }
  expect(requested).toContain("fonts/Noto Sans Regular/0-255.pbf");
  expect((await handle("sprites/ofm_f384/ofm.png")).headers.get("content-type")).toBe("image/png");
});

test("paths outside the allowlist, out-of-range tiles and invented timestamps get a 404 without a fetch", async () => {
  const { requested, fetcher } = upstream();
  const handle = mapProxy(fetcher, LIMITS);
  for (const path of [
    "",
    "styles/liberty",
    "styles%2Fpositron",
    "styles/positron/../../etc/passwd",
    "fonts/..%2F..%2Fsecret/0-255.pbf",
    "fonts/%E0%A4%A/0-255.pbf",
    "fonts/Noto%20Sans%20Mono/0-255.pbf",
    "fonts/Noto%20Sans%20Regular/10-265.pbf",
    "planet/latest/1/1/1.pbf",
    tile(15, 1, 1),
    tile(3, 9, 1),
    tile(14, 99_999, 1),
    "natural_earth/ne2sr/7/1/1.png",
    "natural_earth/ne2sr/2/4/1.png",
    "evil.example/styles/positron",
    "sprites/ofm_f384/ofm.svg",
    `planet/${STAMP}/1/1/${"1".repeat(300)}.pbf`,
  ]) {
    const response = await handle(path);
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("no-store");
  }
  expect(requested).toEqual([]);

  // A made-up timestamp: the proxy asks for the TileJSON once, then refuses the tile.
  expect((await handle(tile(3, 1, 1, "20000101_000000_pt"))).status).toBe(404);
  expect(requested).toEqual(["planet"]);
});

test("a non-200 answer or a type outside the resource's list is a 502 and is not cached", async () => {
  for (const answer of [
    () => new Response(null, { status: 204 }),
    () => new Response("<html>", { headers: { "Content-Type": "text/html" } }),
    () => new Response("{}", { status: 503, headers: { "Content-Type": "application/json" } }),
  ]) {
    const { requested, fetcher } = upstream({ answer });
    const handle = mapProxy(fetcher, LIMITS);
    for (const _ of [1, 2]) {
      const response = await handle("styles/positron");
      expect(response.status).toBe(502);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
    expect(requested).toHaveLength(2);
  }
});

test("a body over the cap or one that stalls past the timeout is a 502", async () => {
  const huge = upstream({
    answer: () =>
      new Response("x".repeat(257), { headers: { "Content-Type": "application/json" } }),
  });
  expect((await mapProxy(huge.fetcher, LIMITS)("styles/positron")).status).toBe(502);

  const stalled = upstream({
    answer: (_path, signal) =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode("{"));
            signal.addEventListener("abort", () => controller.error(signal.reason));
          },
        }),
        { headers: { "Content-Type": "application/json" } },
      ),
  });
  const response = await mapProxy(stalled.fetcher, { ...LIMITS, timeoutMs: 50 })("styles/positron");
  expect(response.status).toBe(502);
  expect(response.headers.get("cache-control")).toBe("no-store");
});

test("parallel misses for one path share a single upstream fetch, and the cache keeps working after", async () => {
  const { requested, fetcher } = upstream();
  const handle = mapProxy(fetcher, LIMITS);
  const answers = await Promise.all([1, 2, 3].map(() => handle("styles/positron")));
  expect(answers.map((response) => response.status)).toEqual([200, 200, 200]);
  await handle("styles/positron");
  expect(requested).toEqual(["styles/positron"]);
});

test("empty tiles still count against the cache, so their number stays bounded", async () => {
  const { requested, fetcher } = upstream({ tileBody: "" });
  // Room for the TileJSON and about two empty tiles: each costs its key and a fixed overhead.
  const handle = mapProxy(fetcher, { ...LIMITS, maxCacheBytes: 1_000 });
  for (const x of [0, 1, 2, 3, 4, 5]) expect((await handle(tile(3, x, 0))).status).toBe(200);
  await handle(tile(3, 0, 0));
  expect(requested.filter((path) => path === tile(3, 0, 0))).toHaveLength(2);
});

test("past the global miss budget the proxy answers 503 without fetching", async () => {
  const { requested, fetcher } = upstream();
  const handle = mapProxy(fetcher, { ...LIMITS, upstreamBurst: 2, upstreamPerSecond: 0 });
  expect((await handle("styles/positron")).status).toBe(200);
  expect((await handle("sprites/ofm_f384/ofm.json")).status).toBe(200);
  const response = await handle("sprites/ofm_f384/ofm.png");
  expect(response.status).toBe(503);
  expect(response.headers.get("cache-control")).toBe("no-store");
  // Hits need no budget.
  expect((await handle("styles/positron")).status).toBe(200);
  expect(requested).toHaveLength(2);
});
