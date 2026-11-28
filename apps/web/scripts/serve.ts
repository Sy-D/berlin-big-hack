import { readdirSync } from "node:fs";
import { join } from "node:path";

export const csp = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "font-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

if (import.meta.main) {
  const files = new Map<string, ReturnType<typeof Bun.file>>(
    readdirSync("dist", { recursive: true, withFileTypes: true })
      .filter((file) => file.isFile())
      .map((file) => {
        const path = join(file.parentPath, file.name);
        return [`/${path.slice("dist/".length)}`, Bun.file(path)] as const;
      }),
  );

  Bun.serve({
    hostname: "127.0.0.1",
    port: 4173,
    fetch(request) {
      const { pathname } = new URL(request.url);
      const headers = { "Content-Security-Policy": csp };
      if (request.method !== "GET") return new Response(null, { status: 404, headers });
      const file = files.get(pathname);
      if (file) return new Response(file, { headers });
      if (request.headers.get("accept")?.includes("text/html")) {
        return new Response(files.get("/index.html"), { headers });
      }
      return new Response(null, { status: 404, headers });
    },
  });
}
