import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { MAP_PREFIX, mapProxy } from "../../../backend/api/src/map-proxy";

const caddyfile = readFileSync(
  new URL("../../../deploy/gcp-vm/host/Caddyfile", import.meta.url),
  "utf8",
);
const policies = [
  ...caddyfile.matchAll(/^\s*Content-Security-Policy[ \t]+"([^"\r\n]+)"[ \t]*$/gim),
];
const policy = policies[0]?.[1];
if (policies.length !== 1 || !policy) {
  throw new Error("Expected exactly one quoted Content-Security-Policy header in the Caddyfile");
}
export const csp = policy;

if (import.meta.main) {
  const output = Bun.argv[2] ?? "dist";
  const files = new Map<string, ReturnType<typeof Bun.file>>(
    readdirSync(output, { recursive: true, withFileTypes: true })
      .filter((file) => file.isFile())
      .map((file) => {
        const path = join(file.parentPath, file.name);
        return [`/${relative(output, path)}`, Bun.file(path)] as const;
      }),
  );

  // The map tiles go through the API's own proxy, as in production, so the CSP sees the same requests.
  const map = mapProxy();
  Bun.serve({
    hostname: "127.0.0.1",
    port: Number(process.env.PORT ?? 4173),
    fetch(request) {
      const { pathname } = new URL(request.url);
      const headers = { "Content-Security-Policy": csp };
      if (request.method !== "GET") return new Response(null, { status: 404, headers });
      if (pathname.startsWith(MAP_PREFIX)) return map(pathname.slice(MAP_PREFIX.length));
      const file = files.get(pathname);
      if (file) return new Response(file, { headers });
      if (request.headers.get("accept")?.includes("text/html")) {
        return new Response(files.get("/index.html"), { headers });
      }
      return new Response(null, { status: 404, headers });
    },
  });
}
