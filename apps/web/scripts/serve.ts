import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const caddyfile = readFileSync(
  new URL("../../../infra/gcp-vm/host/Caddyfile", import.meta.url),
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

export function staticSite(output: string) {
  const files = new Map<string, ReturnType<typeof Bun.file>>(
    readdirSync(output, { recursive: true, withFileTypes: true })
      .filter((file) => file.isFile())
      .map((file) => {
        const path = join(file.parentPath, file.name);
        return [`/${relative(output, path)}`, Bun.file(path)] as const;
      }),
  );
  return (request: Request) => {
    const { pathname } = new URL(request.url);
    const headers = { "Content-Security-Policy": csp };
    if (request.method !== "GET") return new Response(null, { status: 404, headers });
    const file = files.get(pathname);
    if (file) return new Response(file, { headers });
    if (request.headers.get("accept")?.includes("text/html")) {
      return new Response(files.get("/index.html"), { headers });
    }
    return new Response(null, { status: 404, headers });
  };
}

if (import.meta.main) {
  Bun.serve({
    hostname: "127.0.0.1",
    port: Number(process.env.PORT ?? 4173),
    fetch: staticSite(Bun.argv[2] ?? "dist"),
  });
}
