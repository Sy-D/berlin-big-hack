import { chromium } from "@playwright/test";

// Renders the building stills that phones and browsers without WebGL show instead of the 3D scene.
// Build the app and start `bun scripts/serve.ts`, then run
// `bun src/proto/landing-immersive/capture-stills.ts` from apps/web.
const stills = [
  { step: "report", file: "building-report.png" },
  { step: "riser", file: "building-riser.png" },
];
// The scene sits right of centre and fills 76 % of the viewport height. The clip frames it closely.
// At 1.4 device pixels per CSS pixel the files are 980 × 952, as the page's <img> tags declare.
const viewport = { width: 1778, height: 857 };
const clip = { x: 895, y: 106, width: 700, height: 680 };

const browser = await chromium.launch();
// Reduced motion makes the scene cut straight to each step's resting frame.
const page = await browser.newPage({
  viewport,
  deviceScaleFactor: 1.4,
  reducedMotion: "reduce",
});
await page.goto(`${process.env.BASE_URL ?? "http://127.0.0.1:4173"}/proto/landing-immersive`);
await page.locator('[data-scene="ready"]').waitFor();
await page.evaluate(() => {
  document.body.style.background = "transparent";
  // Keep only the canvas: no paper, no map, no text. Hidden steps still give the page its height.
  for (const element of document.querySelectorAll<HTMLElement>("[data-mode]")) {
    element.style.background = "transparent";
  }
  for (const element of document.querySelectorAll<HTMLElement>(
    "[data-mode] > header, [data-scene] > :not(canvas), [data-step]",
  )) {
    element.style.visibility = "hidden";
  }
});
for (const { step, file } of stills) {
  await page.locator(`[data-step="${step}"]`).evaluate(async (section) => {
    const { top, height } = section.getBoundingClientRect();
    window.scrollTo(0, top + window.scrollY + height / 2 - window.innerHeight / 2);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  await page.screenshot({
    path: `public/proto/landing-immersive/${file}`,
    clip,
    omitBackground: true,
  });
}
await browser.close();
