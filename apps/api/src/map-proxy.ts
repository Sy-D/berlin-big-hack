import { z } from "zod";

// The map's style, tiles, glyphs and sprites come through our own origin, so the browser keeps connect-src and
// img-src at 'self'. OpenFreeMap needs no token. The browser rewrites OpenFreeMap URLs to this prefix
// (transformRequest in apps/web/src/explore/map-scene.ts); the proxy never rewrites bodies, so no Host or
// forwarded header can steer a URL.

export const MAP_UPSTREAM = "https://tiles.openfreemap.org";
export const MAP_PREFIX = "/api/map/";

const DAY = 86_400;
/** One rule per resource the positron style loads. Anything else is a 404 and never reaches the upstream. */
const RESOURCES = [
  { path: /^styles\/positron$/, type: "application/json", maxAge: DAY },
  { path: /^(?:backup_)?planet$/, type: "application/json", maxAge: 3_600 },
  {
    path: /^(?:backup_)?planet\/\d{8}_\d{6}_pt\/\d{1,2}\/\d{1,5}\/\d{1,5}\.pbf$/,
    type: "application/x-protobuf",
    maxAge: 7 * DAY,
  },
  { path: /^natural_earth\/ne2sr\/\d\/\d{1,2}\/\d{1,2}\.png$/, type: "image/png", maxAge: 7 * DAY },
  {
    path: /^fonts\/[A-Za-z][A-Za-z ,]{0,99}\/\d{1,5}-\d{1,5}\.pbf$/,
    type: "application/x-protobuf",
    maxAge: 7 * DAY,
  },
  { path: /^sprites\/ofm_f384\/ofm(?:@2x)?\.json$/, type: "application/json", maxAge: 7 * DAY },
  { path: /^sprites\/ofm_f384\/ofm(?:@2x)?\.png$/, type: "image/png", maxAge: 7 * DAY },
] as const;
type Resource = (typeof RESOURCES)[number];

const mapPath = z
  .string()
  .max(200)
  .transform((raw, context) => {
    try {
      return decodeURIComponent(raw);
    } catch {
      context.addIssue({ code: "custom", message: "Malformed escape" });
      return z.NEVER;
    }
  })
  .pipe(z.string().refine((path) => RESOURCES.some((resource) => resource.path.test(path))));

export interface MapProxyLimits {
  /** Upper bound for one upstream body. The largest positron tiles stay well under 1 MB. */
  readonly maxBodyBytes: number;
  /** Upper bound for everything the cache holds. The oldest entries go first. */
  readonly maxCacheBytes: number;
  readonly timeoutMs: number;
}

const DEFAULT_LIMITS: MapProxyLimits = {
  maxBodyBytes: 2_000_000,
  maxCacheBytes: 64_000_000,
  timeoutMs: 8_000,
};

/** A failed or refused request is never cached, here or in the browser. */
function refuse(status: 404 | 502) {
  return new Response(null, { status, headers: { "Cache-Control": "no-store" } });
}

interface Entry {
  readonly body: Uint8Array<ArrayBuffer>;
  readonly expires: number;
}

/**
 * A handler for `GET /api/map/*`. It takes the path after the prefix, still percent-encoded. The upstream fetch is a
 * parameter so tests run without the network.
 */
export function mapProxy(upstream: typeof fetch = fetch, limits = DEFAULT_LIMITS) {
  const cache = new Map<string, Entry>();
  let cachedBytes = 0;

  function remember(key: string, entry: Entry) {
    cache.set(key, entry);
    cachedBytes += entry.body.byteLength;
    for (const [oldKey, old] of cache) {
      if (cachedBytes <= limits.maxCacheBytes) break;
      cache.delete(oldKey);
      cachedBytes -= old.body.byteLength;
    }
  }

  function recall(key: string) {
    const entry = cache.get(key);
    if (!entry) return undefined;
    cache.delete(key);
    if (entry.expires <= Date.now()) {
      cachedBytes -= entry.body.byteLength;
      return undefined;
    }
    cache.set(key, entry);
    return entry;
  }

  async function load(path: string, resource: Resource): Promise<Uint8Array<ArrayBuffer> | null> {
    const response = await upstream(`${MAP_UPSTREAM}/${encodeURI(path)}`, {
      headers: { "User-Agent": "spare-key-map-proxy" },
      redirect: "error",
      signal: AbortSignal.timeout(limits.timeoutMs),
    }).catch(() => null);
    if (!response?.ok) return null;
    const declared = Number(response.headers.get("content-length") ?? 0);
    if (declared > limits.maxBodyBytes) return null;
    const body = new Uint8Array(await response.arrayBuffer());
    if (body.byteLength > limits.maxBodyBytes) return null;
    remember(path, { body, expires: Date.now() + resource.maxAge * 1000 });
    return body;
  }

  return async function handle(encodedPath: string): Promise<Response> {
    const parsed = mapPath.safeParse(encodedPath);
    const resource = parsed.success
      ? RESOURCES.find((candidate) => candidate.path.test(parsed.data))
      : undefined;
    if (!parsed.success || !resource) return refuse(404);
    const body = recall(parsed.data)?.body ?? (await load(parsed.data, resource));
    if (!body) return refuse(502);
    return new Response(body, {
      headers: {
        "Content-Type": resource.type,
        "Cache-Control": `public, max-age=${resource.maxAge}`,
      },
    });
  };
}
