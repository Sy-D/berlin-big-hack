import { AxeBuilder } from "@axe-core/playwright";
import { expect as baseExpect, type Page, test } from "@playwright/test";
import { csp } from "../scripts/serve";

// The built app with the production CSP (scripts/serve.ts), and map tiles through the API's own proxy
// (backend/api/src/map-proxy.ts), so MapLibre, its worker and three.js load exactly as in production.

// Headless Chromium draws WebGL on SwiftShader, on the CPU: one frame of the building takes 0.5 to 1 s there (the
// landing page measures the same). Three WebGL views and a map need more time than the defaults.
test.describe.configure({ timeout: 150_000 });
const expect = baseExpect.configure({ timeout: 25_000 });

declare global {
  interface Window {
    cspViolations: string[];
  }
}

/** CSP reports from the page and from MapLibre's workers, page errors, and console errors. */
async function watch(page: Page) {
  const problems: string[] = [];
  const note = (where: string, type: string, text: string) => {
    if (type === "error" || text.includes("Content Security Policy")) {
      problems.push(`${where} ${type}: ${text}`);
    }
  };
  page.on("console", (message) => note("page", message.type(), message.text()));
  page.on("worker", (worker) => {
    worker.on("console", (message) => note("worker", message.type(), message.text()));
  });
  page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
  await page.addInitScript(() => {
    window.cspViolations = [];
    document.addEventListener("securitypolicyviolation", (event) => {
      window.cspViolations.push(`${event.effectiveDirective} ${event.blockedURI}`);
    });
  });
  return {
    async expectClean() {
      expect(problems).toEqual([]);
      expect(await page.evaluate(() => window.cspViolations)).toEqual([]);
    },
  };
}

const stage = (page: Page) => page.getByTestId("explore-stage");
const here = (page: Page) =>
  page.getByRole("navigation", { name: "Zoom level" }).locator('[aria-current="location"]');

async function expectLevel(page: Page, level: string, name: string) {
  await expect(stage(page)).toHaveAttribute("data-level", level);
  await expect(here(page)).toHaveText(name);
}

for (const viewport of [
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
]) {
  test(`one zoom from the riser out to the globe and back into a building at ${viewport.width}x${viewport.height}`, async ({
    page,
  }, testInfo) => {
    const watcher = await watch(page);
    await page.setViewportSize(viewport);
    const response = await page.goto("/proto/explore");
    expect(response?.headers()["content-security-policy"]).toBe(csp);
    await expect(page.getByTestId("building-layer")).toHaveAttribute("data-ready", "true");
    await expectLevel(page, "building", "Linienstraße");
    await page.screenshot({ path: testInfo.outputPath(`building-${viewport.width}.png`) });

    // In with the keyboard: the apartment, then the riser close-up.
    await page.keyboard.press("+");
    await expectLevel(page, "apartment", "Unit 4");
    await page.keyboard.press("+");
    await expectLevel(page, "object", "Riser");
    await expect(page.getByTestId("closeup-layer")).toHaveAttribute("data-ready", "true");
    // The lit fitting takes the brand's deep lime from the Arbio tokens; an empty value would light it white.
    const highlight = await page
      .getByTestId("closeup-layer")
      .locator("canvas")
      .evaluate((canvas) => getComputedStyle(canvas).getPropertyValue("--color-lime-deep").trim());
    expect(highlight).not.toBe("");
    await expect(page.getByRole("button", { name: "Zoom in" })).toBeDisabled();
    await page.screenshot({ path: testInfo.outputPath(`object-${viewport.width}.png`) });

    // Out through all five levels: two steps by key, two through the breadcrumb.
    await page.keyboard.press("-");
    await expectLevel(page, "apartment", "Unit 4");
    await page.keyboard.press("-");
    await expectLevel(page, "building", "Linienstraße");
    const trail = page.getByRole("navigation", { name: "Zoom level" });
    await trail.getByRole("button", { name: "Berlin" }).click();
    await expectLevel(page, "city", "Berlin");
    await expect(page.getByTestId("map-layer")).toHaveAttribute("data-ready", "true");
    await expect(page.getByRole("button", { name: "Linienstraße" })).toBeVisible();
    await trail.getByRole("button", { name: "All cities" }).click();
    await expectLevel(page, "globe", "All cities");
    await expect(page.getByRole("button", { name: "Zoom out" })).toBeDisabled();
    await expect(page.getByTestId("building-layer")).toHaveAttribute("data-shown", "false");

    // A city pin from the keyboard flies down to its map.
    const vienna = page.getByRole("button", { name: "Vienna" });
    await expect(vienna).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`globe-${viewport.width}.png`) });
    await vienna.focus();
    await page.keyboard.press("Enter");
    await expectLevel(page, "city", "Vienna");

    // A building pin shows its card, then a click carries the camera into the building.
    const neubaugasse = page.getByRole("button", { name: "Neubaugasse" });
    await expect(neubaugasse).toBeVisible();
    await page.mouse.move(0, viewport.height / 2);
    await neubaugasse.hover();
    await expect(page.getByText("3 open reports")).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`city-${viewport.width}.png`) });
    await neubaugasse.click();
    await expectLevel(page, "building", "Neubaugasse");
    await expect(page.getByTestId("building-layer")).toHaveAttribute("data-shown", "true");
    await expect(page.getByTestId("map-layer")).toHaveAttribute("data-shown", "false");
    await expect(trail.getByRole("button")).toHaveText(["All cities", "Vienna"]);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
    await watcher.expectClean();
  });
}

test("the landing page's Explore link opens the explorer at the building", async ({ page }) => {
  const watcher = await watch(page);
  await page.goto("/");
  await page.getByRole("banner").getByRole("link", { name: "Explore" }).click();
  await expect(page).toHaveURL(/\/proto\/explore$/);
  await expect(page.getByTestId("building-layer")).toHaveAttribute("data-ready", "true");
  await expectLevel(page, "building", "Linienstraße");
  await watcher.expectClean();
});

test("under reduced motion every level change is a cut", async ({ page }) => {
  const watcher = await watch(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/proto/explore");
  await expect(page.getByTestId("building-layer")).toHaveAttribute("data-ready", "true");
  const layer = page.getByTestId("building-layer");
  expect(await layer.evaluate((node) => getComputedStyle(node).transitionDuration)).toMatch(
    /^0s(, 0s)*$/,
  );

  await page.getByRole("button", { name: "Zoom out" }).click();
  await expectLevel(page, "city", "Berlin");
  // No fade: the building is gone and the map is fully there on the next frame.
  expect(await layer.evaluate((node) => getComputedStyle(node).opacity)).toBe("0");
  expect(
    await page.getByTestId("map-layer").evaluate((node) => getComputedStyle(node).opacity),
  ).toBe("1");
  await watcher.expectClean();
});

test("the wheel over the building steps one level per flick, and units carry hover cards", async ({
  page,
}) => {
  const watcher = await watch(page);
  await page.goto("/proto/explore");
  const layer = page.getByTestId("building-layer");
  await expect(layer).toHaveAttribute("data-ready", "true");

  // React Aria opens hover cards for a pointer it has seen move; a keyboard focus opens them too.
  await page.mouse.move(10, 10);
  await page.getByRole("button", { name: "Unit 7" }).hover();
  await expect(page.getByText("On the shared hot-water riser")).toBeVisible();
  await page.getByRole("button", { name: "Unit 4" }).focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Unit 5" })).toBeFocused();
  await expect(page.getByText("Own water supply, no shared riser")).toBeVisible();

  const box = await layer.boundingBox();
  if (!box) throw new Error("No building layer");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3);
  await page.mouse.wheel(0, -240);
  await expectLevel(page, "apartment", "Unit 4");
  await page.waitForTimeout(800);
  await page.mouse.wheel(0, 240);
  await expectLevel(page, "building", "Linienstraße");
  await watcher.expectClean();
});

test("the explorer passes axe on the building, the apartment and the globe", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/proto/explore");
  const audit = async () =>
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .exclude("canvas")
        .analyze()
    ).violations;
  await expect(page.getByTestId("building-layer")).toHaveAttribute("data-ready", "true");
  expect(await audit()).toEqual([]);
  await page.getByRole("button", { name: "Unit 2" }).click();
  await expectLevel(page, "apartment", "Unit 2");
  expect(await audit()).toEqual([]);
  await page.getByRole("button", { name: "All cities" }).click();
  await expect(page.getByRole("button", { name: "Berlin" })).toBeVisible();
  expect(await audit()).toEqual([]);
});

test("when the map style cannot load, the globe lists the cities instead", async ({ page }) => {
  await page.route("**/api/map/styles/**", (route) => route.fulfill({ status: 502 }));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/proto/explore");
  await page
    .getByRole("navigation", { name: "Zoom level" })
    .getByRole("button", { name: "All cities" })
    .click();
  const cities = page.getByRole("list", { name: "Cities" });
  await expect(cities).toBeVisible();
  await cities.getByRole("button", { name: "Vienna" }).click();
  await expectLevel(page, "city", "Vienna");
  await expect(page.getByRole("list", { name: "Buildings" })).toContainText("Neubaugasse");
});
