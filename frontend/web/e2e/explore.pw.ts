import { AxeBuilder } from "@axe-core/playwright";
import { expect as baseExpect, type Page, test } from "@playwright/test";
import { csp } from "../scripts/serve";
import { UNIT_IDS } from "../src/explore/landing";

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
  page.on("console", (message) => {
    // The static server has no vitals endpoint, as in scaffold.pw.ts; a beacon there is not the explorer's error.
    if (!message.location().url.endsWith("/api/vitals"))
      note("page", message.type(), message.text());
  });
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
    // Screenshot only: let the camera land and the tiles draw.
    await page.waitForTimeout(2000);
    await page.screenshot({ path: testInfo.outputPath(`globe-${viewport.width}.png`) });
    await vienna.focus();
    await page.keyboard.press("Enter");
    await expectLevel(page, "city", "Vienna");

    // A building dot has no text on the map. Its hover card has the details; a click picks it and opens the panel,
    // and "Enter building" carries the camera into the building.
    const neubaugasse = page.getByRole("button", { name: "Neubaugasse" });
    await expect(neubaugasse).toBeVisible();
    await expect(neubaugasse).toHaveText("");
    await expect(neubaugasse).toHaveAttribute("data-status", "urgent");
    await page.mouse.move(0, viewport.height / 2);
    await neubaugasse.hover();
    await expect(page.getByText("Neubaugasse 41, 1070 Wien")).toBeVisible();
    await expect(page.getByText("1 urgent, 2 open")).toBeVisible();
    await expect(page.getByText("Last report 29 Nov, 07:55")).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`city-${viewport.width}.png`) });
    await neubaugasse.click();
    await expect(neubaugasse).toHaveAttribute("data-selected", "true");
    const panel = page.getByTestId("building-panel");
    await expect(panel.getByRole("heading")).toContainText("Neubaugasse");
    await expect(panel).toContainText("Neubaugasse 41, 1070 Wien");
    await expect(panel.getByRole("listitem")).toHaveCount(UNIT_IDS.length);
    await expectLevel(page, "city", "Vienna");
    await page.mouse.move(0, viewport.height / 2);
    // Screenshot only: let the hover card close and the ring finish its transition.
    await page.waitForTimeout(600);
    await page.screenshot({ path: testInfo.outputPath(`city-picked-${viewport.width}.png`) });
    await panel.getByRole("button", { name: "Enter building" }).click();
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

test("the keyboard tabs through the dots, picks one, closes the panel with Escape and enters the building", async ({
  page,
}) => {
  const watcher = await watch(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/proto/explore");
  await expect(page.getByTestId("building-layer")).toHaveAttribute("data-ready", "true");
  const trail = page.getByRole("navigation", { name: "Zoom level" });
  await trail.getByRole("button", { name: "Berlin" }).click();
  await expectLevel(page, "city", "Berlin");
  await expect(page.getByTestId("map-layer")).toHaveAttribute("data-ready", "true");

  // From the breadcrumb, Tab goes straight to the dots (the map canvas is no stop), and focus opens each card.
  await trail.getByRole("button", { name: "All cities" }).focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Linienstraße" })).toBeFocused();
  await expect(page.getByText("Linienstraße 140, 10115 Berlin")).toBeVisible();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  const graefestrasse = page.getByRole("button", { name: "Graefestraße" });
  await expect(graefestrasse).toBeFocused();
  await expect(page.getByText("Graefestraße 18, 10967 Berlin")).toBeVisible();

  // Enter picks the dot and moves focus to the panel's way in.
  await page.keyboard.press("Enter");
  const panel = page.getByTestId("building-panel");
  const enter = panel.getByRole("button", { name: "Enter building" });
  await expect(enter).toBeFocused();
  await expect(graefestrasse).toHaveAttribute("data-selected", "true");
  await expect(panel).toContainText("1 open");
  const violations = (
    await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .exclude("canvas")
      .analyze()
  ).violations;
  expect(violations).toEqual([]);

  // Escape closes the panel and gives focus back to the dot.
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(graefestrasse).toBeFocused();
  await expect(graefestrasse).not.toHaveAttribute("data-selected");

  await page.keyboard.press("Enter");
  await expect(enter).toBeFocused();
  await page.keyboard.press("Enter");
  await expectLevel(page, "building", "Graefestraße");
  await watcher.expectClean();
});

test("on the globe a city is one dot sized by its buildings, with a card, and a click flies down", async ({
  page,
}) => {
  const watcher = await watch(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/proto/explore");
  await page
    .getByRole("navigation", { name: "Zoom level" })
    .getByRole("button", { name: "All cities" })
    .click();
  await expectLevel(page, "globe", "All cities");
  const berlin = page.getByRole("button", { name: "Berlin" });
  const hamburg = page.getByRole("button", { name: "Hamburg" });
  await expect(berlin).toHaveText("");
  const [big, small] = await Promise.all([berlin.boundingBox(), hamburg.boundingBox()]);
  expect(big?.width ?? 0).toBeGreaterThan(small?.width ?? 0);
  await expect(berlin).toHaveAttribute("data-status", "urgent");

  await page.mouse.move(0, 300);
  await berlin.hover();
  await expect(page.getByText(`3 buildings, ${3 * UNIT_IDS.length} apartments`)).toBeVisible();
  await expect(page.getByText("1 urgent, 2 open")).toBeVisible();
  await berlin.click();
  await expectLevel(page, "city", "Berlin");
  await watcher.expectClean();
});

test("dots zoomed out until they would touch are pushed apart", async ({ page }) => {
  const watcher = await watch(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/proto/explore");
  await page
    .getByRole("navigation", { name: "Zoom level" })
    .getByRole("button", { name: "All cities" })
    .click();
  await expect(page.getByTestId("map-layer")).toHaveAttribute("data-ready", "true");
  const berlin = page.getByRole("button", { name: "Berlin" });
  const hamburg = page.getByRole("button", { name: "Hamburg" });
  await expect(berlin).toBeVisible();

  // Out past the globe's own zoom: Berlin and Hamburg end up a few pixels apart on the map.
  const map = await page.getByTestId("map-layer").boundingBox();
  if (!map) throw new Error("No map layer");
  await page.mouse.move(map.x + map.width / 2, map.y + map.height / 2);
  for (const _ of [1, 2, 3, 4, 5, 6]) {
    await page.mouse.wheel(0, 400);
    await page.waitForTimeout(150);
  }
  await expectLevel(page, "globe", "All cities");
  const space = async () => {
    const [a, b] = await Promise.all([berlin.boundingBox(), hamburg.boundingBox()]);
    if (!a || !b) return -1;
    const distance = Math.hypot(
      a.x + a.width / 2 - (b.x + b.width / 2),
      a.y + a.height / 2 - (b.y + b.height / 2),
    );
    return distance - a.width / 2 - b.width / 2;
  };
  await expect.poll(space).toBeGreaterThanOrEqual(3);
  await watcher.expectClean();
});

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test("each dot has a 44 px target", async ({ page }) => {
    await page.goto("/proto/explore");
    await page
      .getByRole("navigation", { name: "Zoom level" })
      .getByRole("button", { name: "All cities" })
      .click();
    const hamburg = page.getByRole("button", { name: "Hamburg" });
    await expect(hamburg).toBeVisible();
    expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)).toBe(true);
    const target = await hamburg.evaluate((dot) => {
      const after = getComputedStyle(dot, "::after");
      return [after.width, after.height];
    });
    expect(target).toEqual(["44px", "44px"]);
  });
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
