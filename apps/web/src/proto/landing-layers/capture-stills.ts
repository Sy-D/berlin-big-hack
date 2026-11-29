// Captures the phone and no-WebGL stills from the page's own 3D renderer.
// Needs cwebp (libwebp). Run from apps/web against a production build:
//   bun run build && bun scripts/serve.ts & bun src/proto/landing-layers/capture-stills.ts
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const origin = Bun.argv[2] ?? "http://127.0.0.1:4173";
const stills = [
  { file: "building-first.webp", view: "building", progress: 0.42 },
  { file: "building-both.webp", view: "building", progress: 0.68 },
  { file: "fault.webp", view: "fault", progress: 0.92 },
] as const;

const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 2,
});
await page.goto(`${origin}/proto/landing-layers`);
await page.locator('[data-scene="ready"]').waitFor();

for (const { file, view, progress } of stills) {
  await page.evaluate((target) => {
    const story = document.getElementById("story");
    if (!story) throw new Error("Missing story section");
    const top = story.getBoundingClientRect().top + window.scrollY;
    window.scrollTo(0, top + target * (story.offsetHeight - window.innerHeight));
  }, progress);
  const scene = page.locator(`#story [data-view="${view}"]`);
  await scene.evaluate((element) => {
    if (!(element instanceof HTMLElement)) throw new Error("Expected an HTML element");
    for (const root of [document.documentElement, document.body]) {
      root.style.background = "transparent";
      root.style.visibility = "hidden";
    }
    Object.assign(element.style, {
      position: "fixed",
      inset: "auto",
      left: "0px",
      top: "0px",
      width: "480px",
      height: "360px",
      opacity: "1",
      transform: "none",
      visibility: "visible",
    });
  });
  await page.waitForTimeout(300);
  const png = join(tmpdir(), `${file}.png`);
  await page.screenshot({
    path: png,
    clip: { x: 0, y: 0, width: 480, height: 360 },
    omitBackground: true,
  });
  const output = new URL(`stills/${file}`, import.meta.url).pathname;
  const encoded = Bun.spawnSync([
    "cwebp",
    "-quiet",
    "-q",
    "82",
    "-alpha_q",
    "100",
    png,
    "-o",
    output,
  ]);
  if (!encoded.success) throw new Error(`cwebp failed for ${file}: ${encoded.stderr.toString()}`);
  await scene.evaluate((element) => element.removeAttribute("style"));
}

await browser.close();
