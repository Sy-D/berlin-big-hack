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
  textured: "Textured dollhouse",
  ops: "Clean ops",
} as const;
type LookId = keyof typeof lookNames;
const lookIds: LookId[] = ["flat", "studio", "baked", "textured", "ops"];

// The page writes this note from the model it drew: the sizes are those of the images the
// browser decoded for the materials. A lightmap that did not load leaves no size to print.
const assetNotes = {
  flat: "variants/apartment_flat.glb · no textures",
  studio: "variants/apartment_ao.glb · ambient occlusion in vertex colours",
  baked: "variants/apartment_baked.glb · lightmap 2048 × 2048 px",
  textured:
    "variants/apartment_textured.glb · lightmap 2048 × 2048 px · 3 detail textures, 512 × 512 px",
  ops: "apartment.glb · no textures",
} satisfies Record<LookId, string>;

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
  return readPixels(page, await canvas.screenshot());
}

async function readPixels(page: Page, screenshot: Buffer): Promise<Pixels> {
  const png = screenshot.toString("base64");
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

/**
 * Share of pixels that differ between two screenshots of the same size by more than 2 of 255 in
 * any colour channel. It finds fine detail that the cell means of `difference` average away.
 */
async function changedPixels(page: Page, a: Buffer, b: Buffer) {
  return page.evaluate(
    async (encoded) => {
      const [first, second] = await Promise.all(
        encoded.map(async (png) => {
          const bytes = Uint8Array.from(atob(png), (character) => character.charCodeAt(0));
          const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
          const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
          if (!context) throw new Error("No 2D context");
          context.drawImage(bitmap, 0, 0);
          return context.getImageData(0, 0, bitmap.width, bitmap.height).data;
        }),
      );
      if (!first || !second || first.length !== second.length) {
        throw new Error("The screenshots differ in size");
      }
      let changed = 0;
      for (let offset = 0; offset < first.length; offset += 4) {
        const step = Math.max(
          Math.abs((first[offset] ?? 0) - (second[offset] ?? 0)),
          Math.abs((first[offset + 1] ?? 0) - (second[offset + 1] ?? 0)),
          Math.abs((first[offset + 2] ?? 0) - (second[offset + 2] ?? 0)),
        );
        if (step > 2) changed += 1;
      }
      return changed / (first.length / 4);
    },
    [a.toString("base64"), b.toString("base64")],
  );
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
const assetNote = (page: Page) =>
  page.getByRole("paragraph").filter({ has: page.getByText("Asset", { exact: true }) });

test("every look draws the apartment in the full view and the tile under the CSP", async ({
  page,
}) => {
  const renders = new Map<LookId, Pixels>();
  const screenshots = new Map<LookId, Buffer>();
  for (const look of lookIds) {
    const response = await page.goto(`/proto/apartment?v=${look}`);
    expect(response?.headers()["content-security-policy"]).toBe(csp);
    await expect(drawnLook(page, look)).toBeVisible();
    await expect(page.getByRole("radio", { name: lookNames[look] })).toBeChecked();
    await expect(assetNote(page)).toHaveText(`Asset ${assetNotes[look]}`);

    const screenshot = await fullView(page).screenshot();
    const full = await readPixels(page, screenshot);
    expectDrawn(full);
    expectDrawn(await samplePixels(page, tileView(page)));
    renders.set(look, full);
    screenshots.set(look, screenshot);
  }

  // Five looks, not one look under five names.
  const render = (look: LookId) => {
    const pixels = renders.get(look);
    if (!pixels) throw new Error(`No render for ${look}`);
    return pixels;
  };
  for (const [index, look] of lookIds.entries()) {
    for (const other of lookIds.slice(index + 1)) {
      // The detail textures keep each surface's mean colour, so this pair is compared below.
      if (look === "baked" && other === "textured") continue;
      expect(difference(render(look), render(other)), `${look} against ${other}`).toBeGreaterThan(
        3,
      );
    }
  }
  // Plank seams and tile grout reach the screen. The textures are faint at this distance: they
  // change 3.5 % of the pixels here, and a model without them changes none.
  const baked = screenshots.get("baked");
  const textured = screenshots.get("textured");
  if (!baked || !textured) throw new Error("No screenshot of baked or textured");
  expect(await changedPixels(page, baked, textured)).toBeGreaterThan(0.015);
});

test("a look fetches its own files, and no model file is fetched before the 3D view", async ({
  page,
}) => {
  const fetched: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/models/")) fetched.push(pathname.replace("/models/variants/", ""));
  });
  /** The model files requested since the last call, once `look` has drawn. */
  const fetchedFor = async (look: LookId) => {
    await expect(drawnLook(page, look)).toBeVisible();
    return fetched.splice(0).toSorted();
  };

  await page.goto("/");
  await page.waitForLoadState("networkidle");
  expect(fetched).toEqual([]);

  await page.goto("/proto/apartment?v=flat");
  expect(await fetchedFor("flat")).toEqual(["apartment_flat.glb"]);
  await page.keyboard.press("2");
  expect(await fetchedFor("studio")).toEqual(["apartment_ao.glb"]);
  await page.keyboard.press("3");
  expect(await fetchedFor("baked")).toEqual(["apartment_baked.glb", "apartment_lightmap.png"]);
  await page.keyboard.press("4");
  expect(await fetchedFor("textured")).toEqual([
    "apartment_fabric.png",
    "apartment_lightmap.png",
    "apartment_planks.png",
    "apartment_textured.glb",
    "apartment_tiles.png",
  ]);
});

test("the variant toggle works by click, by keys 1-5 and by arrow keys, and sets ?v=", async ({
  page,
}) => {
  await page.goto("/proto/apartment");
  await expect(drawnLook(page, "flat")).toBeVisible();
  const toggle = page.getByRole("radiogroup", { name: "Look variant" });
  await expect(toggle.getByRole("radio")).toHaveCount(5);
  await expect(toggle.getByRole("radio", { name: "Flat" })).toBeChecked();

  await toggle.getByRole("radio", { name: "Soft studio" }).click();
  await expect(page).toHaveURL(/\/proto\/apartment\?v=studio$/);
  await expect(drawnLook(page, "studio")).toBeVisible();
  await expect(assetNote(page)).toHaveText(`Asset ${assetNotes.studio}`);

  await page.keyboard.press("5");
  await expect(page).toHaveURL(/\?v=ops$/);
  await expect(toggle.getByRole("radio", { name: "Clean ops" })).toBeChecked();
  await expect(drawnLook(page, "ops")).toBeVisible();
  await expect(assetNote(page)).toHaveText(`Asset ${assetNotes.ops}`);

  await page.keyboard.press("4");
  await expect(page).toHaveURL(/\?v=textured$/);
  await expect(toggle.getByRole("radio", { name: "Textured dollhouse" })).toBeChecked();
  await expect(drawnLook(page, "textured")).toBeVisible();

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
