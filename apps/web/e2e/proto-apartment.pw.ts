import { AxeBuilder } from "@axe-core/playwright";
import { expect, test as base } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { csp } from "../scripts/serve";

// The same page checks as scaffold.pw.ts: no CSP violation, no console error, no failed response.
const test = base.extend<{ browserChecks: void }>({
  browserChecks: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => {
        if (message.type() === "error" && !message.location().url.endsWith("/api/vitals")) {
          errors.push(message.text());
        }
      });
      page.on("response", (response) => {
        const pathname = new URL(response.url()).pathname;
        // One session in ten sends web vitals. The endpoint is a reserved 404 until the API has it.
        if (
          response.status() >= 400 &&
          !(pathname === "/api/vitals" && response.status() === 404)
        ) {
          errors.push(`${response.status()} ${pathname}`);
        }
      });
      await page.addInitScript(() => {
        document.addEventListener("securitypolicyviolation", (event) => {
          document.documentElement.dataset.cspViolation = event.violatedDirective;
        });
      });
      // Camera presets jump instead of tweening, so a screenshot never lands mid-flight.
      await page.emulateMedia({ reducedMotion: "reduce" });
      await use();
      await expect(page.locator("[data-csp-violation]")).toHaveCount(0);
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});

const lookNames = {
  flat: "Flat",
  studio: "Soft studio",
  baked: "Baked dollhouse",
  ops: "Clean ops",
} as const;
type LookId = keyof typeof lookNames;
const lookIds: LookId[] = ["flat", "studio", "baked", "ops"];

type Pixels = {
  /** Distinct colours after rounding each channel to 16 steps. */
  colours: number;
  /** Share of pixels that differ from the most common colour, which is the backdrop. */
  drawn: number;
  /** Mean red, green and blue of an 8 x 6 grid of cells, for comparing two renders. */
  cells: number[];
};

/** Reads the pixels the browser composited for `canvas`, from a screenshot of it. */
async function samplePixels(page: Page, canvas: Locator): Promise<Pixels> {
  const png = (await canvas.screenshot()).toString("base64");
  return page.evaluate(async (encoded) => {
    const bytes = Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
    if (!context) throw new Error("No 2D context");
    context.drawImage(bitmap, 0, 0);
    const { data, width, height } = context.getImageData(0, 0, bitmap.width, bitmap.height);

    const counts = new Map<number, number>();
    const columns = 8;
    const rows = 6;
    const sums = Array.from({ length: columns * rows * 3 }, () => 0);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const offset = (y * width + x) * 4;
        const red = data[offset] ?? 0;
        const green = data[offset + 1] ?? 0;
        const blue = data[offset + 2] ?? 0;
        const colour = ((red >> 4) << 8) | ((green >> 4) << 4) | (blue >> 4);
        counts.set(colour, (counts.get(colour) ?? 0) + 1);
        const cell = Math.floor((y * rows) / height) * columns + Math.floor((x * columns) / width);
        sums[cell * 3] = (sums[cell * 3] ?? 0) + red;
        sums[cell * 3 + 1] = (sums[cell * 3 + 1] ?? 0) + green;
        sums[cell * 3 + 2] = (sums[cell * 3 + 2] ?? 0) + blue;
      }
    }
    const pixelsPerCell = (width * height) / (columns * rows);
    return {
      colours: counts.size,
      drawn: 1 - Math.max(...counts.values()) / (width * height),
      cells: sums.map((sum) => sum / pixelsPerCell),
    };
  }, png);
}

/** Mean absolute difference per colour channel between two renders, on a 0-255 scale. */
function difference(a: Pixels, b: Pixels) {
  return (
    a.cells.reduce((sum, value, index) => sum + Math.abs(value - (b.cells[index] ?? 0)), 0) /
    a.cells.length
  );
}

/**
 * The stage redraws on the next animation frame, after the DOM has changed. This waits for the
 * frame: it resolves with the first render that differs from `before` by more than `threshold`.
 */
async function redrawn(page: Page, before: Pixels, threshold: number) {
  let latest = before;
  await expect
    .poll(async () => {
      latest = await samplePixels(page, fullView(page));
      return difference(before, latest);
    })
    .toBeGreaterThan(threshold);
  return latest;
}

function brightness(pixels: Pixels) {
  return pixels.cells.reduce((sum, value) => sum + value, 0) / pixels.cells.length;
}

function expectDrawn(pixels: Pixels) {
  expect(pixels.colours).toBeGreaterThan(24);
  expect(pixels.drawn).toBeGreaterThan(0.1);
  expect(pixels.drawn).toBeLessThan(0.95);
}

const fullView = (page: Page) => page.getByRole("img", { name: /view$/ });
const tileView = (page: Page) => page.getByRole("img", { name: /320 pixel tile$/ });
const drawnLook = (page: Page, look: LookId) => page.locator(`[data-look="${look}"]`);

test("every look draws the apartment in the full view and the tile under the CSP", async ({
  page,
}) => {
  const renders = new Map<LookId, Pixels>();
  for (const look of lookIds) {
    const response = await page.goto(`/proto/apartment?v=${look}`);
    expect(response?.headers()["content-security-policy"]).toBe(csp);
    await expect(drawnLook(page, look)).toBeVisible();
    await expect(page.getByRole("radio", { name: lookNames[look] })).toBeChecked();

    const full = await samplePixels(page, fullView(page));
    expectDrawn(full);
    expectDrawn(await samplePixels(page, tileView(page)));
    renders.set(look, full);
  }

  // Four looks, not one look under four names.
  for (const [index, look] of lookIds.entries()) {
    for (const other of lookIds.slice(index + 1)) {
      const a = renders.get(look);
      const b = renders.get(other);
      if (!a || !b) throw new Error(`No render for ${look} or ${other}`);
      expect(difference(a, b), `${look} against ${other}`).toBeGreaterThan(3);
    }
  }
});

test("the variant toggle works by click, by keys 1-4 and by arrow keys, and sets ?v=", async ({
  page,
}) => {
  await page.goto("/proto/apartment");
  await expect(drawnLook(page, "flat")).toBeVisible();
  const toggle = page.getByRole("radiogroup", { name: "Look variant" });
  await expect(toggle.getByRole("radio")).toHaveCount(4);
  await expect(toggle.getByRole("radio", { name: "Flat" })).toBeChecked();

  await toggle.getByRole("radio", { name: "Soft studio" }).click();
  await expect(page).toHaveURL(/\/proto\/apartment\?v=studio$/);
  await expect(drawnLook(page, "studio")).toBeVisible();
  await expect(page.getByText("Asset pending")).toBeVisible();

  await page.keyboard.press("4");
  await expect(page).toHaveURL(/\?v=ops$/);
  await expect(toggle.getByRole("radio", { name: "Clean ops" })).toBeChecked();
  await expect(drawnLook(page, "ops")).toBeVisible();
  await expect(page.getByText("Asset pending")).toHaveCount(0);

  await page.keyboard.press("3");
  await expect(toggle.getByRole("radio", { name: "Baked dollhouse" })).toBeChecked();
  await expect(drawnLook(page, "baked")).toBeVisible();

  await toggle.getByRole("radio", { name: "Baked dollhouse" }).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page).toHaveURL(/\?v=studio$/);
  await expect(toggle.getByRole("radio", { name: "Soft studio" })).toBeFocused();

  await page.keyboard.press("1");
  await expect(page).toHaveURL(/\?v=flat$/);
  await expect(drawnLook(page, "flat")).toBeVisible();
});

test("an unknown ?v= falls back to the baseline", async ({ page }) => {
  await page.goto("/proto/apartment?v=nonsense");
  await expect(drawnLook(page, "flat")).toBeVisible();
  await expect(page.getByRole("radio", { name: "Flat" })).toBeChecked();
});

test("the demo states work in a look: pick an asset, change camera, widen scope, tune", async ({
  page,
}) => {
  await page.goto("/proto/apartment?v=ops");
  await expect(drawnLook(page, "ops")).toBeVisible();
  const readout = page.getByRole("status").filter({ hasText: /selected|·/ });
  await expect(readout).toHaveText(/^Nothing selected/);
  const idle = await samplePixels(page, fullView(page));

  // The hot-water tank, picked in the 3D view itself.
  const box = await fullView(page).boundingBox();
  if (!box) throw new Error("The full view has no layout box");
  await page.mouse.click(box.x + box.width * 0.634, box.y + box.height * 0.2);
  await expect(readout).toHaveText("Hot-water tank · Bathroom");
  await expect(page.getByRole("button", { name: "Hot-water tank" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await redrawn(page, idle, 0.05);

  await page.keyboard.press("Escape");
  await expect(readout).toHaveText(/^Nothing selected/);

  await page.getByRole("button", { name: "Stopcock" }).click();
  await page.getByRole("radio", { name: "Fault bathroom" }).check();
  await expect(readout).toHaveText("Stopcock · Bathroom");
  const fault = await redrawn(page, idle, 3);
  expectDrawn(fault);

  await page.getByRole("radio", { name: "Technician entrance" }).check();
  const technician = await redrawn(page, fault, 3);
  expectDrawn(technician);

  await page.getByRole("button", { name: "Stopcock" }).click();
  await page.getByRole("button", { name: "Scope widened" }).click();
  await expect(page.getByRole("radio", { name: "Building" })).toBeChecked();
  await expect(readout).toHaveText("Heating riser · 2 units affected");
  expectDrawn(await redrawn(page, technician, 3));

  await page.getByRole("button", { name: "Scope widened" }).click();
  await expect(page.getByRole("radio", { name: "Unit", exact: true })).toBeChecked();
  await expect
    .poll(async () => difference(idle, await samplePixels(page, fullView(page))))
    .toBeLessThan(0.05);

  // Exposure darkens the render, and the number is on screen.
  await page.getByRole("slider", { name: "Exposure" }).fill("0.2");
  await expect(page.getByText("exposure 0.20", { exact: false })).toBeVisible();
  expect(brightness(await redrawn(page, idle, 3))).toBeLessThan(brightness(idle) - 20);
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(page.getByText("exposure 1.00", { exact: false })).toBeVisible();
});

test("the harness chrome has no axe violations", async ({ page }) => {
  await page.goto("/proto/apartment?v=studio");
  await expect(drawnLook(page, "studio")).toBeVisible();
  await page.getByRole("button", { name: "Key box" }).click();
  await page.getByRole("button", { name: "Scope widened" }).click();
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations).toEqual([]);
});
