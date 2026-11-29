import { type ChildProcess, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { build } from "vite";

// VITE_PUBLIC_POPPY_URL is baked in at build time, so each case builds the app with its own value (the variable in
// the environment wins over a local .env) and serves it with the production CSP.
const POPPY = "https://poppy.example";

async function serveBuild(value: string, port: number) {
  const outDir = mkdtempSync(join(tmpdir(), "sparekey-login-"));
  process.env.VITE_PUBLIC_POPPY_URL = value;
  try {
    await build({ logLevel: "error", build: { outDir, emptyOutDir: true } });
  } finally {
    delete process.env.VITE_PUBLIC_POPPY_URL;
  }
  const server = spawn("bun", ["scripts/serve.ts", outDir], {
    env: { ...process.env, PORT: String(port) },
    stdio: "ignore",
  });
  await expect
    .poll(() =>
      fetch(`http://127.0.0.1:${port}/index.html`).then(
        (response) => response.ok,
        () => false,
      ),
    )
    .toBe(true);
  return { server, outDir };
}

function stop(served: { server: ChildProcess; outDir: string }) {
  served.server.kill();
  rmSync(served.outDir, { recursive: true, force: true });
}

test.describe.configure({ timeout: 120_000 });

test("Log in opens the Poppy staff login when the Poppy URL is set", async ({ page }) => {
  const served = await serveBuild(`${POPPY}/`, 4180);
  try {
    await page.goto("http://127.0.0.1:4180/");
    const login = page.getByRole("banner").getByRole("link", { name: "Log in" });
    await expect(login).toHaveAttribute("href", `${POPPY}/sparekey-staff.html`);
  } finally {
    stop(served);
  }
});

test("there is no Log in link when the Poppy URL is unset", async ({ page }) => {
  const served = await serveBuild("", 4181);
  try {
    await page.goto("http://127.0.0.1:4181/");
    await expect(page.getByRole("heading", { level: 1, name: "SpareKey" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Log in" })).toHaveCount(0);
  } finally {
    stop(served);
  }
});

test("a Poppy URL over plain HTTP outside localhost fails the build", async () => {
  process.env.VITE_PUBLIC_POPPY_URL = "http://poppy.example";
  try {
    await expect(build({ logLevel: "silent", build: { write: false } })).rejects.toThrow();
  } finally {
    delete process.env.VITE_PUBLIC_POPPY_URL;
  }
});
