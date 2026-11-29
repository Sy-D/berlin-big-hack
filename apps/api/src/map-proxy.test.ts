import { expect, test } from "bun:test";
import { MAP_UPSTREAM, mapProxy } from "./map-proxy";

/** A stand-in for OpenFreeMap that records what it was asked for. */
function upstream(body = "tile", init: ResponseInit = {}) {
  const requested: string[] = [];
  const fetcher: typeof fetch = Object.assign(
    async (input: string | URL | Request) => {
      requested.push(String(input));
      return new Response(body, init);
    },
    { preconnect: fetch.preconnect },
  );
  return { requested, fetcher };
}

const LIMITS = { maxBodyBytes: 16, maxCacheBytes: 32, timeoutMs: 1_000 };

function tile(x: number) {
  return `planet/20261122_124456_pt/3/${x}/1.pbf`;
}

test("a tile is fetched from OpenFreeMap once, then served from the cache with a public max-age", async () => {
  const { requested, fetcher } = upstream("pbf-bytes");
  const handle = mapProxy(fetcher, LIMITS);
  const path = "planet/20261122_124456_pt/12/2200/1343.pbf";
  for (const _ of [1, 2]) {
    const response = await handle(path);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("pbf-bytes");
    expect(response.headers.get("content-type")).toBe("application/x-protobuf");
    expect(response.headers.get("cache-control")).toBe("public, max-age=604800");
  }
  expect(requested).toEqual([`${MAP_UPSTREAM}/${path}`]);
});

test("the style, TileJSON, glyphs, sprites and shaded relief pass; the font stack keeps its spaces", async () => {
  const { requested, fetcher } = upstream("{}");
  const handle = mapProxy(fetcher, LIMITS);
  for (const path of [
    "styles/positron",
    "backup_planet",
    "fonts/Noto%20Sans%20Regular/0-255.pbf",
    "sprites/ofm_f384/ofm@2x.json",
    "sprites/ofm_f384/ofm@2x.png",
    "natural_earth/ne2sr/2/1/1.png",
  ]) {
    expect((await handle(path)).status).toBe(200);
  }
  expect(requested).toContain(`${MAP_UPSTREAM}/fonts/Noto%20Sans%20Regular/0-255.pbf`);
  expect((await handle("sprites/ofm_f384/ofm.png")).headers.get("content-type")).toBe("image/png");
});

test("paths outside the allowlist get a 404 and never reach the upstream", async () => {
  const { requested, fetcher } = upstream();
  const handle = mapProxy(fetcher, LIMITS);
  for (const path of [
    "",
    "styles/liberty",
    "styles/positron/../../etc/passwd",
    "fonts/..%2F..%2Fsecret/0-255.pbf",
    "fonts/Noto%2FSans/0-255.pbf",
    "fonts/%E0%A4%A/0-255.pbf",
    "planet/latest/1/1/1.pbf",
    "evil.example/styles/positron",
    "sprites/ofm_f384/ofm.svg",
    `planet/20261122_124456_pt/1/1/${"1".repeat(300)}.pbf`,
  ]) {
    const response = await handle(path);
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("no-store");
  }
  expect(requested).toEqual([]);
});

test("an upstream failure or an oversized body is a 502 and is not cached", async () => {
  const failing = upstream("", { status: 503 });
  const handle = mapProxy(failing.fetcher, LIMITS);
  expect((await handle("styles/positron")).status).toBe(502);
  expect((await handle("styles/positron")).status).toBe(502);
  expect(failing.requested).toHaveLength(2);

  const huge = upstream("x".repeat(17));
  expect((await mapProxy(huge.fetcher, LIMITS)("styles/positron")).status).toBe(502);
});

test("the cache drops the oldest entries past its byte limit", async () => {
  const { requested, fetcher } = upstream("0123456789abcdef");
  const handle = mapProxy(fetcher, LIMITS);
  for (const x of [1, 2, 3]) await handle(tile(x));
  await handle(tile(3));
  await handle(tile(1));
  // Two 16-byte bodies fit in 32 bytes: tile 3 was still cached, tile 1 had been dropped.
  expect(requested.map((url) => url.split("/")[6])).toEqual(["1", "2", "3", "1"]);
});
