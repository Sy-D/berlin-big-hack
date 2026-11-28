import { readdirSync } from "node:fs";
import { join, relative } from "node:path";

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
  const output = Bun.argv[2] ?? "dist";
  process.env.PORT ??= "4173";
  const files = new Map<string, ReturnType<typeof Bun.file>>(
    readdirSync(output, { recursive: true, withFileTypes: true })
      .filter((file) => file.isFile())
      .map((file) => {
        const path = join(file.parentPath, file.name);
        return [`/${relative(output, path)}`, Bun.file(path)] as const;
      }),
  );

  Bun.serve({
    hostname: "127.0.0.1",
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
