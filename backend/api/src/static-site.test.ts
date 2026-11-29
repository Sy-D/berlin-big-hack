import { afterAll, expect, test } from "bun:test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withStaticSite } from "./static-site";

const parent = await mkdtemp(join(tmpdir(), "static-site-"));
const root = join(parent, "web");
await mkdir(join(root, "assets"), { recursive: true });
await writeFile(join(root, "index.html"), "<!doctype html><title>app</title>");
await writeFile(join(root, "assets", "main-abc123.js"), "console.log(1)");
await writeFile(join(root, "favicon.svg"), "<svg/>");
await writeFile(join(parent, "secret.txt"), "outside the web root");
afterAll(() => rm(parent, { recursive: true, force: true }));

const api = { fetch: (request: Request) => new Response(`api ${new URL(request.url).pathname}`) };
const site = withStaticSite(api, root);
async function get(path: string, method = "GET") {
  const response = await site.fetch(
    new Request(`https://example.test${path}`, { method }),
    undefined,
  );
  if (!response) throw new Error(`no response for ${path}`);
  return response;
}

test("API prefixes reach the API for every method", async () => {
  for (const path of ["/api/vitals", "/auth/session", "/guest/step-up", "/api"]) {
    expect(await (await get(path, "POST")).text()).toBe(`api ${path}`);
  }
});

test("a hashed asset is served with a long cache lifetime", async () => {
  const response = await get("/assets/main-abc123.js");
  expect(response.status).toBe(200);
  expect(await response.text()).toBe("console.log(1)");
  expect(response.headers.get("cache-control")).toContain("immutable");
});

test("a public file is served and revalidated", async () => {
  const response = await get("/favicon.svg");
  expect(await response.text()).toBe("<svg/>");
  expect(response.headers.get("cache-control")).toBe("no-cache");
});

test("page routes fall back to index.html", async () => {
  for (const path of ["/", "/ops", "/g/some-token", "/tech/"]) {
    const response = await get(path);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("<title>app</title>");
  }
});

test("a missing asset is a 404, not the app shell", async () => {
  expect((await get("/assets/gone.js")).status).toBe(404);
});

test("encoded parent segments cannot leave the web root", async () => {
  for (const path of ["/../secret.txt", "/%2e%2e/secret.txt", "/assets/..%2f..%2fsecret.txt"]) {
    expect(await (await get(path)).text()).not.toContain("outside the web root");
  }
});

test("writes to page routes are refused", async () => {
  expect((await get("/ops", "POST")).status).toBe(405);
});

test("without a root the server is unchanged", () => {
  expect(withStaticSite(api, undefined)).toBe(api);
});
