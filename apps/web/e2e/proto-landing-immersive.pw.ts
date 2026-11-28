import { AxeBuilder } from "@axe-core/playwright";
import { expect as baseExpect, test as base } from "@playwright/test";
import type { Page } from "@playwright/test";
import { csp } from "../scripts/serve";

const route = "/proto/landing-immersive";
// CI draws WebGL in software, so the camera needs longer to arrive than on a GPU.
const expect = baseExpect.configure({ timeout: 20_000 });

async function checkAccessibility(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations).toEqual([]);
}

/** Scrolls so the viewport centre sits `travel` of the way from one step's centre to the next. */
async function scrollBetweenSteps(page: Page, step: string, travel = 0) {
  await page.locator(`[data-step="${step}"]`).evaluate(async (section, fraction) => {
    const [from = 0, to = from] = [section, section.nextElementSibling ?? section].map(
      (element) => {
        const { top, height } = element.getBoundingClientRect();
        return top + window.scrollY + height / 2;
      },
    );
    window.scrollTo(0, from + (to - from) * fraction - window.innerHeight / 2);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }, travel);
}

function stageValue(page: Page, property: string) {
  return page
    .locator("[data-scene]")
    .evaluate((stage, name) => Number(stage.style.getPropertyValue(name)), property);
}

const test = base.extend<{ browserChecks: void; sceneRequests: string[] }>({
  browserChecks: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      // One load in ten posts web vitals. The endpoint is pending, as in the scaffold tests.
      page.on("console", (message) => {
        if (message.type() === "error" && !message.location().url.endsWith("/api/vitals")) {
          errors.push(message.text());
        }
      });
      page.on("response", (response) => {
        const { pathname } = new URL(response.url());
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
      await use();
      await expect(page.locator("[data-csp-violation]")).toHaveCount(0);
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
  sceneRequests: async ({ page }, use) => {
    const requests: string[] = [];
    page.on("request", (request) => {
      const { pathname } = new URL(request.url());
      if (/\/assets\/scene-|\.glb$/.test(pathname)) requests.push(pathname);
    });
    await use(requests);
  },
});

test.describe("desktop", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("the camera follows the scroll from Europe to the fault under the production CSP", async ({
    page,
  }) => {
    test.slow();
    await page.addInitScript(() => {
      new PerformanceObserver((list) => {
        const entry = list.getEntries().at(-1);
        if (entry instanceof LargestContentfulPaint) {
          document.documentElement.dataset.lcp =
            entry.element?.closest("[data-step]")?.getAttribute("data-step") ?? "";
        }
      }).observe({ type: "largest-contentful-paint", buffered: true });
      let shift = 0;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if ("value" in entry && Number.isFinite(entry.value)) shift += Number(entry.value);
        }
        document.documentElement.dataset.cls = String(shift);
      }).observe({ type: "layout-shift", buffered: true });
    });
    const response = await page.goto(route);
    expect(response?.headers()["content-security-policy"]).toBe(csp);
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "No hot water in unit 4. Someone already owns it.",
      }),
    ).toBeVisible();
    await expect(page.locator("[data-mode]")).toHaveAttribute("data-mode", "immersive");
    const stage = page.locator("[data-scene]");
    await expect(stage).toHaveAttribute("data-scene", "ready");
    // The headline is the largest paint, so nothing fetched later can move it.
    await expect(page.locator("html")).toHaveAttribute("data-lcp", "europe");
    await checkAccessibility(page);

    // Europe: the map is at rest and no unit is marked.
    expect(await stageValue(page, "--map-zoom")).toBe(1);
    const unit4 = page.locator('[data-label="unit4"]');
    await expect(unit4).toHaveCSS("opacity", "0");

    // Halfway to the building the map is part-way through its zoom: the move is tied to the scroll.
    await scrollBetweenSteps(page, "europe", 0.5);
    await expect.poll(() => stageValue(page, "--map-zoom")).toBeGreaterThan(2);
    expect(await stageValue(page, "--map-zoom")).toBeLessThan(5);

    // First report: the building has replaced the map and unit 4 is marked.
    await scrollBetweenSteps(page, "report");
    await expect.poll(() => stageValue(page, "--map-opacity")).toBe(0);
    await expect(unit4).toHaveCSS("opacity", "1");
    await expect(unit4).toBeInViewport();
    await expect(page.locator('[data-label="unit7"]')).toHaveCSS("opacity", "0");
    const building = await page.screenshot({ clip: { x: 640, y: 100, width: 600, height: 600 } });
    // A drawn scene compresses far worse than flat paper.
    expect(building.byteLength).toBeGreaterThan(40_000);

    // Second report: unit 7 joins, and the guest's message is on the page.
    await scrollBetweenSteps(page, "riser");
    await expect(page.locator('[data-label="unit7"]')).toHaveCSS("opacity", "1");
    await expect(page.getByText("The shower is cold.")).toBeInViewport();

    await scrollBetweenSteps(page, "ticket");
    await expect(page.getByText("because 2 cases, same building, 40 min")).toBeInViewport();
    await checkAccessibility(page);

    // Close-up: the unit markers are gone and the stopcock is named.
    await scrollBetweenSteps(page, "fault");
    const stopcock = page.locator('[data-label="fault"]');
    await expect(stopcock).toHaveCSS("opacity", "1");
    await expect(stopcock).toBeInViewport();
    await expect(unit4).toHaveCSS("opacity", "0");
    const closeUp = await page.screenshot({ clip: { x: 640, y: 100, width: 600, height: 600 } });
    expect(closeUp.equals(building)).toBe(false);
    await expect(
      page.getByRole("listitem").filter({ hasText: "Close the stopcock" }),
    ).toHaveAttribute("aria-current", "step");

    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(page.getByRole("heading", { name: "From guest problem to fixed." })).toBeVisible();
    await checkAccessibility(page);
    expect(Number(await page.locator("html").getAttribute("data-cls"))).toBeLessThan(0.05);

    await page.getByRole("link", { name: "Open the app" }).last().click();
    await expect(page.getByRole("heading", { level: 1, name: "Spare Key" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  });

  test("the first action jumps to the first report", async ({ page }) => {
    await page.goto(route);
    await page.getByRole("link", { name: "Follow one report" }).click();
    await expect(
      page.getByRole("heading", { name: "The report takes one sentence." }),
    ).toBeInViewport();
    await expect(page.getByText("Maintenance owns it. Next update by 10:00.")).toBeInViewport();
    await expect.poll(() => stageValue(page, "--map-opacity")).toBe(0);
  });

  test.describe("reduced motion", () => {
    test.use({ reducedMotion: "reduce" });

    test("shows static frames and cuts between them", async ({ page }) => {
      await page.goto(route);
      await expect(page.locator("[data-scene]")).toHaveAttribute("data-scene", "ready");
      const unit4 = page.locator('[data-label="unit4"]');

      // Short of halfway, the picture is still the Europe frame, untouched.
      await scrollBetweenSteps(page, "europe", 0.45);
      expect(await stageValue(page, "--map-zoom")).toBe(1);
      expect(await stageValue(page, "--map-opacity")).toBe(1);
      await expect(unit4).toHaveCSS("opacity", "0");

      // Past halfway it is the building frame, complete, with no frames in between.
      await scrollBetweenSteps(page, "europe", 0.55);
      expect(await stageValue(page, "--map-opacity")).toBe(0);
      await expect(unit4).toHaveCSS("opacity", "1");
      await expect(page.locator("canvas")).toHaveCSS("transition-duration", "0s");
      await checkAccessibility(page);
    });
  });

  test("without WebGL the page tells the story with stills", async ({ page, sceneRequests }) => {
    await page.addInitScript(() => {
      const getContext = HTMLCanvasElement.prototype.getContext;
      // SAFETY: the wrapper passes every call through unchanged, apart from refusing WebGL 2.
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args) {
        return args[0] === "webgl2" ? null : getContext.apply(this, args);
      } as typeof getContext;
    });
    await page.goto(route);
    await expect(page.locator("[data-mode]")).toHaveAttribute("data-mode", "stills");
    await expect(page.locator("canvas")).toHaveCount(0);
    const still = page.getByRole("img", { name: /Unit 4 on the middle floor is highlighted/ });
    await still.scrollIntoViewIfNeeded();
    await expect(still).not.toHaveJSProperty("naturalWidth", 0);
    await checkAccessibility(page);
    expect(sceneRequests).toEqual([]);
  });
});

test.describe("phone, 390 px wide", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("gets the story with stills and never loads the 3D chunk", async ({
    page,
    sceneRequests,
  }) => {
    await page.goto(route);
    await expect(page.locator("[data-mode]")).toHaveAttribute("data-mode", "stills");
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "No hot water in unit 4. Someone already owns it.",
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("img", { name: "Dot map of Europe with Berlin marked" }),
    ).toBeVisible();
    await checkAccessibility(page);

    await page.getByRole("link", { name: "Follow one report" }).tap();
    await expect(page.getByRole("img", { name: /Unit 4 on the middle floor/ })).toBeInViewport();

    // Every still reserves its space before it loads, and loads when it is reached.
    const stills = page.locator("main img");
    await expect(stills).toHaveCount(5);
    for (const still of await stills.all()) {
      await expect(still).toHaveAttribute("width", /^\d+$/);
      await expect(still).toHaveAttribute("height", /^\d+$/);
      await still.scrollIntoViewIfNeeded();
      await expect(still).not.toHaveJSProperty("naturalWidth", 0);
    }
    await expect(page.getByText("because 2 cases, same building, 40 min")).toBeVisible();
    await expect(page.getByText("Close the stopcock")).toBeVisible();

    // Nothing is wider than the screen, and the actions are big enough to tap.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    for (const action of await page.getByRole("link").all()) {
      expect((await action.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    }
    await checkAccessibility(page);
    expect(sceneRequests).toEqual([]);
  });
});
