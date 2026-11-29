import { z } from "zod";

// The map's style, tiles, glyphs and sprites come through our own origin, so the browser keeps connect-src and
// img-src at 'self'. OpenFreeMap needs no token. The browser rewrites OpenFreeMap URLs to this prefix
// (transformRequest in frontend/web/src/explore/map-scene.ts); the proxy never rewrites bodies, so no Host or
// forwarded header can steer a URL.

export const MAP_UPSTREAM = "https://tiles.openfreemap.org";
export const MAP_PREFIX = "/api/map/";

const DAY = 86_400;
const JSON_TYPES = ["application/json"] as const;
const PNG_TYPES = ["image/png"] as const;
const PROTOBUF_TYPES = ["application/x-protobuf"] as const;
const TILE_TYPES = ["application/vnd.mapbox-vector-tile", "application/x-protobuf"] as const;

/** A tile address exists only inside its zoom range: z up to `maxZoom`, x and y below 2^z. */
function tileInRange(maxZoom: number, zoom: string, x: string, y: string) {
  const side = 2 ** Number(zoom);
  return Number(zoom) <= maxZoom && Number(x) < side && Number(y) < side;
}

/**
 * One rule per resource the positron style loads, with the content types OpenFreeMap answers with. Anything else is
 * a 404 and never reaches the upstream. `valid` checks what a pattern cannot: tile ranges and glyph blocks.
 */
const RESOURCES = [
  { kind: "style", path: /^styles\/positron$/, types: JSON_TYPES, maxAge: DAY },
  { kind: "tilejson", path: /^(?:backup_)?planet$/, types: JSON_TYPES, maxAge: 3_600 },
  {
    kind: "tile",
    path: /^((?:backup_)?planet)\/(\d{8}_\d{6}_pt)\/(\d{1,2})\/(\d{1,5})\/(\d{1,5})\.pbf$/,
    types: TILE_TYPES,
    maxAge: 7 * DAY,
    // The planet TileJSON says maxzoom 14.
    valid: ([, , , zoom = "", x = "", y = ""]: RegExpExecArray) => tileInRange(14, zoom, x, y),
  },
  {
    kind: "relief",
    path: /^natural_earth\/ne2sr\/(\d)\/(\d{1,2})\/(\d{1,2})\.png$/,
    types: PNG_TYPES,
    maxAge: 7 * DAY,
    // The style's ne2_shaded source says maxzoom 6.
    valid: ([, zoom = "", x = "", y = ""]: RegExpExecArray) => tileInRange(6, zoom, x, y),
  },
  {
    kind: "glyphs",
    path: /^fonts\/Noto Sans (?:Regular|Bold|Italic)\/(\d{1,5})-(\d{1,5})\.pbf$/,
    types: PROTOBUF_TYPES,
    maxAge: 7 * DAY,
    // Glyph blocks are 256 code points: 0-255, 256-511, ... up to 65280-65535.
    valid: ([, start = "", end = ""]: RegExpExecArray) =>
      Number(start) % 256 === 0 && Number(start) <= 65_280 && Number(end) === Number(start) + 255,
  },
  {
    kind: "sprite",
    path: /^sprites\/ofm_f384\/ofm(?:@2x)?\.json$/,
    types: JSON_TYPES,
    maxAge: 7 * DAY,
  },
  {
    kind: "sprite",
    path: /^sprites\/ofm_f384\/ofm(?:@2x)?\.png$/,
    types: PNG_TYPES,
    maxAge: 7 * DAY,
  },
] as const;
type Resource = (typeof RESOURCES)[number];

interface Match {
  readonly path: string;
  readonly resource: Resource;
  readonly groups: RegExpExecArray;
}

function matchOf(path: string): Match | undefined {
  for (const resource of RESOURCES) {
    const groups = resource.path.exec(path);
    if (groups && (!("valid" in resource) || resource.valid(groups))) {
      return { path, resource, groups };
    }
  }
  return undefined;
}

const mapPath = z
  .string()
  .max(200)
  // An encoded slash never belongs in a map path. Refusing it before decoding keeps one decoded text per request.
  .refine((raw) => !/%2f/i.test(raw), "Encoded slash")
  .transform((raw, context) => {
    try {
      return decodeURIComponent(raw);
    } catch {
      context.addIssue({ code: "custom", message: "Malformed escape" });
      return z.NEVER;
    }
  })
  .transform((path, context) => {
    const match = matchOf(path);
    if (!match) {
      context.addIssue({ code: "custom", message: "Not a map resource" });
      return z.NEVER;
    }
    return match;
  });

/** The tile set's current timestamp, from a TileJSON body. Tiles under any other timestamp are refused. */
const tileJson = z.object({ tiles: z.array(z.string()).min(1) });
function stampOf(body: Uint8Array): string | undefined {
  try {
    const [template = ""] = tileJson.parse(JSON.parse(new TextDecoder().decode(body))).tiles;
    return /\/(\d{8}_\d{6}_pt)\//.exec(template)?.[1];
  } catch {
    return undefined;
  }
}

export interface MapProxyLimits {
  /** Upper bound for one upstream body. The largest positron tiles stay well under 1 MB. */
  readonly maxBodyBytes: number;
  /** Upper bound for the cache: bodies, keys and a fixed overhead per entry. The oldest entries go first. */
  readonly maxCacheBytes: number;
  readonly timeoutMs: number;
  /** Upstream fetches the proxy may start at once after a quiet spell, across all callers. */
  readonly upstreamBurst: number;
  /** Upstream fetches the budget regains per second. */
  readonly upstreamPerSecond: number;
}

const DEFAULT_LIMITS: MapProxyLimits = {
  maxBodyBytes: 2_000_000,
  maxCacheBytes: 64_000_000,
  timeoutMs: 8_000,
  upstreamBurst: 120,
  upstreamPerSecond: 30,
};

/** What a cache entry costs beyond its body and key: the Map slot, the entry object and the typed array. */
const ENTRY_OVERHEAD = 256;

/** A failed or refused request is never cached, here or in the browser. */
function refuse(status: 404 | 502 | 503) {
  return new Response(null, { status, headers: { "Cache-Control": "no-store" } });
}

/** Reads a body up to `max` bytes. Null when it is longer. Throws when the stream fails or times out. */
async function readCapped(
  response: Response,
  max: number,
): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!response.body) return new Uint8Array(0);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

interface Entry {
  readonly body: Uint8Array<ArrayBuffer>;
  readonly expires: number;
}

type Outcome =
  | { readonly ok: true; readonly body: Uint8Array<ArrayBuffer> }
  | { readonly ok: false; readonly status: 502 | 503 };
const FAILED = { ok: false, status: 502 } as const;
const BUSY = { ok: false, status: 503 } as const;

/**
 * A handler for `GET /api/map/*`. It takes the path after the prefix, still percent-encoded. The upstream fetch is a
 * parameter so tests run without the network.
 */
export function mapProxy(upstream: typeof fetch = fetch, limits = DEFAULT_LIMITS) {
  const cache = new Map<string, Entry>();
  /** Misses already on their way upstream; a second caller for the same path waits for the first. */
  const pending = new Map<string, Promise<Outcome>>();
  const stamps = new WeakMap<Uint8Array, string | undefined>();
  let cachedBytes = 0;
  let tokens = limits.upstreamBurst;
  let refilled = Date.now();

  const sizeOf = (key: string, entry: Entry) => entry.body.byteLength + key.length + ENTRY_OVERHEAD;

  function forget(key: string) {
    const entry = cache.get(key);
    if (!entry) return;
    cache.delete(key);
    cachedBytes -= sizeOf(key, entry);
  }

  function remember(key: string, entry: Entry) {
    forget(key);
    cache.set(key, entry);
    cachedBytes += sizeOf(key, entry);
    for (const oldKey of cache.keys()) {
      if (cachedBytes <= limits.maxCacheBytes) break;
      forget(oldKey);
    }
  }

  function recall(key: string) {
    const entry = cache.get(key);
    if (!entry) return undefined;
    if (entry.expires <= Date.now()) {
      forget(key);
      return undefined;
    }
    cache.delete(key);
    cache.set(key, entry);
    return entry;
  }

  function takeToken() {
    const now = Date.now();
    tokens = Math.min(
      limits.upstreamBurst,
      tokens + ((now - refilled) / 1000) * limits.upstreamPerSecond,
    );
    refilled = now;
    if (tokens < 1) return false;
    tokens -= 1;
    return true;
  }

  async function load({ path, resource }: Match): Promise<Outcome> {
    if (!takeToken()) return BUSY;
    try {
      const response = await upstream(`${MAP_UPSTREAM}/${encodeURI(path)}`, {
        headers: { "User-Agent": "spare-key-map-proxy" },
        redirect: "error",
        signal: AbortSignal.timeout(limits.timeoutMs),
      });
      const type = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
      const accepted: readonly string[] = resource.types;
      if (response.status !== 200 || !accepted.includes(type)) {
        await response.body?.cancel();
        return FAILED;
      }
      const body = await readCapped(response, limits.maxBodyBytes);
      if (!body) return FAILED;
      remember(path, { body, expires: Date.now() + resource.maxAge * 1000 });
      return { ok: true, body };
    } catch {
      return FAILED;
    }
  }

  function obtain(match: Match): Promise<Outcome> {
    const cached = recall(match.path);
    if (cached) return Promise.resolve({ ok: true, body: cached.body });
    const waiting = pending.get(match.path);
    if (waiting) return waiting;
    const started = load(match).finally(() => pending.delete(match.path));
    pending.set(match.path, started);
    return started;
  }

  /** Only the timestamp the current TileJSON names; an invented one would always miss and fetch a full tile. */
  async function tileAllowed(set: string, stamp: string | undefined): Promise<Outcome | null> {
    const tileset = matchOf(set);
    if (!tileset) return null;
    const outcome = await obtain(tileset);
    if (!outcome.ok) return outcome;
    if (!stamps.has(outcome.body)) stamps.set(outcome.body, stampOf(outcome.body));
    return stamps.get(outcome.body) === stamp ? outcome : null;
  }

  return async function handle(encodedPath: string): Promise<Response> {
    const parsed = mapPath.safeParse(encodedPath);
    if (!parsed.success) return refuse(404);
    const match = parsed.data;
    if (match.resource.kind === "tile") {
      const [, set = "", stamp] = match.groups;
      const tileset = await tileAllowed(set, stamp);
      if (!tileset) return refuse(404);
      if (!tileset.ok) return refuse(tileset.status);
    }
    const outcome = await obtain(match);
    if (!outcome.ok) return refuse(outcome.status);
    return new Response(outcome.body, {
      headers: {
        "Content-Type": match.resource.types[0],
        "Cache-Control": `public, max-age=${match.resource.maxAge}`,
      },
    });
  };
}
