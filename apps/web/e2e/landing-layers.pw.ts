import { AxeBuilder } from "@axe-core/playwright";
import { expect, test as base } from "@playwright/test";
import type { Page } from "@playwright/test";
import { csp } from "../scripts/serve";

const route = "/proto/landing-layers";
const threeChunk = /\/assets\/stage-.*\.js$/;
const model = "/models/apartment.glb";

async function checkAccessibility(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations).toEqual([]);
}

// Same checks as scaffold.pw.ts: no CSP violation, console error, page error or failed request.
const test = base.extend<{ browserChecks: void; requests: string[] }>({
  requests: async ({ page }, use) => {
    const requests: string[] = [];
    page.on("request", (request) => requests.push(new URL(request.url()).pathname));
    await use(requests);
  },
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
        if (response.status() >= 400 && pathname !== "/api/vitals") {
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
});

/** Scrolls so the pinned story is at `progress` (0–1) of its scroll range. */
async function scrollStory(page: Page, progress: number) {
  await page.evaluate((target) => {
    const story = document.getElementById("story");
    if (!story) throw new Error("Missing story section");
    const top = story.getBoundingClientRect().top + window.scrollY;
    window.scrollTo(0, top + target * (story.offsetHeight - window.innerHeight));
  }, progress);
}

const story = (page: Page) => page.locator("#story");

// Headless Chromium only offers WebGL through SwiftShader when asked.
test.use({ launchOptions: { args: ["--enable-unsafe-swiftshader"] } });

test.describe("desktop", () => {
  test.use({
    viewport: { width: 1440, height: 900 },
  });

  test("the hero still paints first, then one WebGL stage paints every view", async ({
    page,
    requests,
  }) => {
    await page.addInitScript(() => {
      new PerformanceObserver((list) => {
        const entry = list.getEntries().at(-1);
        if (entry instanceof LargestContentfulPaint) {
          document.documentElement.dataset.lcp = entry.element?.tagName;
        }
      }).observe({ type: "largest-contentful-paint", buffered: true });
    });
    const response = await page.goto(route);
    expect(response?.headers()["content-security-policy"]).toBe(csp);
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: /The shower is cold\.\s*Someone already owns it\./,
      }),
    ).toBeVisible();

    // The headline is the LCP at this size. The hero still has reserved dimensions and is requested
    // from the route's beforeLoad, before the page chunk it would otherwise wait for.
    await expect(page.locator("html")).toHaveAttribute("data-lcp", /^(H1|IMG)$/);
    const hero = page.locator('[data-view="apartment"] img');
    await expect(hero).toHaveAttribute("fetchpriority", "high");
    await expect(hero).toHaveAttribute("width", "960");
    await expect(hero).toHaveJSProperty("naturalWidth", 960);
    const still = requests.findIndex((path) => /\/assets\/apartment-.*\.webp$/.test(path));
    const pageChunk = requests.findIndex((path) =>
      /\/assets\/proto\.landing-layers-.*\.js$/.test(path),
    );
    expect(still).toBeGreaterThanOrEqual(0);
    expect(still).toBeLessThan(pageChunk);

    await expect(story(page)).toHaveAttribute("data-scene", "ready");
    await expect(page.locator('[data-painted="true"]')).toHaveCount(4);
    expect(requests.filter((path) => threeChunk.test(path))).toHaveLength(1);
    expect(requests.filter((path) => path === model)).toHaveLength(1);
    await checkAccessibility(page);
  });

  test("scrolling scrubs the story from Europe to the building to the bathroom and back", async ({
    page,
  }) => {
    await page.goto(route);
    await expect(story(page)).toHaveAttribute("data-scene", "ready");
    const building = page.locator('#story [data-view="building"] canvas');
    const pixels = () =>
      building.evaluate((canvas) => {
        if (!(canvas instanceof HTMLCanvasElement)) throw new Error("Expected a canvas");
        return canvas.toDataURL();
      });

    const frames: string[] = [];
    for (const [progress, step] of [
      [0.1, "0"],
      [0.42, "1"],
      [0.68, "2"],
      [0.92, "3"],
    ] as const) {
      await scrollStory(page, progress);
      await expect(story(page)).toHaveAttribute("data-step", step);
      frames.push(await pixels());
    }
    // Unit 4 lights for the first report; unit 7 and the riser light for the second.
    expect(new Set(frames.slice(0, 3)).size).toBe(3);
    await expect(page.locator('#story [data-view="fault"]')).toHaveCSS("opacity", "1");
    await checkAccessibility(page);

    await scrollStory(page, 0.1);
    await expect(story(page)).toHaveAttribute("data-step", "0");
    expect(await pixels()).toBe(frames[0]);
  });

  test("browsers without WebGL2 keep the stills and never fetch three.js or the model", async ({
    page,
    requests,
  }) => {
    await page.addInitScript(() => {
      Reflect.deleteProperty(window, "WebGL2RenderingContext");
    });
    await page.goto(route);
    await expect(story(page)).toHaveAttribute("data-scene", "stills");
    await expect(page.locator("canvas")).toHaveCount(0);
    await scrollStory(page, 0.68);
    await expect(page.locator('#story [data-view="building"] img')).toHaveJSProperty(
      "complete",
      true,
    );
    expect(requests.filter((path) => threeChunk.test(path) || path === model)).toEqual([]);
  });
});

test.describe("reduced motion", () => {
  test.use({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });

  test("layers stay still and the story cuts between static frames", async ({ page }) => {
    await page.goto(route);
    await expect(story(page)).toHaveAttribute("data-scene", "ready");

    for (const layer of await page.locator("[data-depth]").all()) {
      await expect(layer).toHaveCSS("transform", "none");
    }
    await page.mouse.move(200, 600);
    await page.mouse.move(1200, 800);
    await expect(page.locator('[data-depth="cards"]')).toHaveCSS("transform", "none");

    // Inside a step, scrolling changes nothing; only crossing into the next step cuts.
    for (const [progress, frame] of [
      [0.05, "0.1250"],
      [0.2, "0.1250"],
      [0.3, "0.3750"],
      [0.6, "0.6250"],
      [0.95, "0.8750"],
    ] as const) {
      await scrollStory(page, progress);
      await expect
        .poll(() => story(page).evaluate((element) => element.style.getPropertyValue("--p")))
        .toBe(frame);
    }
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
    await checkAccessibility(page);
  });
});

test.describe("phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("phones get stills in one column, without three.js or the model", async ({
    page,
    requests,
  }) => {
    await page.goto(route);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(story(page)).toHaveAttribute("data-scene", "stills");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
    await checkAccessibility(page);

    const stills = page.getByRole("img", { name: /Building cutaway|Bathroom of unit 4/ });
    await expect(stills).toHaveCount(3);
    for (const still of await stills.all()) {
      await still.scrollIntoViewIfNeeded();
      await expect(still).toHaveJSProperty("complete", true);
      expect(
        await still.evaluate((image) => image instanceof HTMLImageElement && image.naturalWidth),
      ).toBe(960);
    }
    await expect(page.locator("canvas")).toHaveCount(0);
    expect(requests.filter((path) => threeChunk.test(path) || path === model)).toEqual([]);

    await page.getByRole("link", { name: "Open the operator board" }).first().tap();
    await expect(page).toHaveURL(/\/units$/);
  });
});
