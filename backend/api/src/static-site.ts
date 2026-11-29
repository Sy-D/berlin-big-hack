import { join, resolve, sep } from "node:path";

/** Paths the API owns. Everything else is the single-page app. */
const apiPath = /^\/(api|auth|guest)(\/|$)/;

type Answer = Response | undefined;
interface Site<S> {
  fetch(request: Request, server: S): Answer | Promise<Answer>;
}

/**
 * Serves the built web app from `root` next to the API, so one container answers the whole origin.
 * Files under `/assets/` are content-hashed and cached for a year. Unknown non-asset paths get
 * `index.html`, which the client router resolves. Without a root the server is returned unchanged.
 */
export function withStaticSite<S, T extends Site<S>>(
  server: T,
  root: string | undefined,
): Omit<T, "fetch"> & Site<S> {
  if (root === undefined) return server;
  const base = resolve(root);
  const index = Bun.file(join(base, "index.html"));
  return {
    ...server,
    async fetch(request: Request, bunServer: S) {
      const { pathname } = new URL(request.url);
      if (apiPath.test(pathname)) return server.fetch(request, bunServer);
      if (request.method !== "GET" && request.method !== "HEAD")
        return new Response("Method unavailable", { status: 405, headers: { allow: "GET, HEAD" } });
      const path = resolve(base, `.${pathname}`);
      const asset = Bun.file(path);
      if (path.startsWith(base + sep) && !pathname.endsWith("/") && (await asset.exists())) {
        const cache = pathname.startsWith("/assets/")
          ? "public, max-age=31536000, immutable"
          : "no-cache";
        return new Response(asset, { headers: { "cache-control": cache } });
      }
      if (pathname.startsWith("/assets/")) return new Response("Not found", { status: 404 });
      return new Response(index, {
        headers: { "cache-control": "no-cache", "content-type": "text/html;charset=utf-8" },
      });
    },
  };
}
