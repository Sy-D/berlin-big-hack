/** Where staff land after sign-in when no usable target was asked for. */
export const defaultRedirect = "/ops";

/**
 * Turns the `redirect` search parameter into a path on this origin. The parameter comes from a
 * link anyone can craft, so everything that would leave the origin falls back to the default:
 * absolute URLs, protocol-relative `//host`, the `/\host` form browsers read as `//host`, and
 * paths that only become `//host` after URL normalisation (tabs, newlines, `/.//host`).
 */
export function safeRedirect(target: string | undefined, origin: string) {
  if (!target?.startsWith("/") || !URL.canParse(target, origin)) return defaultRedirect;
  const url = new URL(target, origin);
  if (url.origin !== origin || url.pathname.startsWith("//") || url.pathname === "/sign-in") {
    return defaultRedirect;
  }
  return url.pathname + url.search + url.hash;
}
