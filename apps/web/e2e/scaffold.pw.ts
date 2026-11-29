import { AxeBuilder } from "@axe-core/playwright";
import { expect, test as base } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { csp } from "../scripts/serve";

async function checkAccessibility(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations).toEqual([]);
}

async function expectInViewport(target: Locator, viewportHeight: number) {
  const box = await target.boundingBox();
  if (!box) throw new Error("The element must be visible");
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(viewportHeight);
}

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
});

base("CSP blocks inline scripts", async ({ page }) => {
  await page.goto("/");
  await expect(page.addScriptTag({ content: "document.title = 'Inline script'" })).rejects.toThrow(
    /Content Security Policy/i,
  );
});

base("CSP blocks inline styles", async ({ page }) => {
  await page.goto("/");
  await expect(page.addStyleTag({ content: "body { color: red }" })).rejects.toThrow(
    /Content Security Policy/i,
  );
});

base("CSP blocks inline style attributes", async ({ page }) => {
  await page.goto("/");
  const result = await page.evaluate(async () => {
    const violation = new Promise<string>((resolve) => {
      document.addEventListener("securitypolicyviolation", (event) =>
        resolve(event.effectiveDirective),
      );
      setTimeout(() => resolve("no violation"), 2000);
    });
    const probe = document.createElement("div");
    probe.setAttribute("style", "color: rgb(255, 0, 0)");
    document.body.append(probe);
    return { color: getComputedStyle(probe).color, directive: await violation };
  });
  expect(result.color).not.toBe("rgb(255, 0, 0)");
  expect(result.directive).toBe("style-src-attr");
});

test("cold overview and warm navigation work under CSP with extracted CSS", async ({ page }) => {
  await page.addInitScript(() => {
    new PerformanceObserver((list) => {
      const entry = list.getEntries().at(-1);
      if (entry instanceof LargestContentfulPaint) {
        document.documentElement.dataset.lcp = entry.element?.tagName;
      }
    }).observe({ type: "largest-contentful-paint", buffered: true });
  });
  const response = await page.goto("/app");
  expect(response?.headers()["content-security-policy"]).toBe(csp);
  await expect(page.getByRole("heading", { name: "Spare Key" })).toBeVisible();
  await expect(page.locator("[data-renderer]")).toHaveAttribute(
    "data-renderer",
    process.env.RENDERER ?? "redact",
  );
  await expect(page.locator("img")).toHaveCSS("display", "block");
  await expect(page.locator("img")).toHaveJSProperty("naturalWidth", 128);
  await expect(page.locator("html")).toHaveAttribute("data-lcp", "IMG");
  await checkAccessibility(page);

  const preloaded = page.waitForResponse((result) => /\/assets\/units\.index-/.test(result.url()));
  const units = page.getByRole("link", { name: "Browse units" });
  await units.focus();
  expect((await preloaded).ok()).toBe(true);
  await units.press("Enter");
  await expect(page.getByRole("status")).toHaveText("Showing 1–50 of 2000 units");
  await checkAccessibility(page);

  const filter = page.getByRole("searchbox", { name: "Filter units" });
  await filter.pressSequentially("Apartment 1999");
  await expect(page.getByRole("status")).toHaveText("Showing 1–1 of 1 units");
  await expect(page.getByRole("link", { name: "Apartment 1999" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Apartment 0001" })).toHaveCount(0);
  await filter.fill("");
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(page.getByRole("status")).toHaveText("Showing 51–100 of 2000 units");
});

test("a direct link loads the secondary panel, portal form and chart", async ({ page }) => {
  await page.clock.install({ time: new Date("2025-01-01") });
  await page.clock.pauseAt(new Date("2025-01-02"));
  await page.goto("/units/unit-1999", { waitUntil: "commit" });
  await expect(page.getByRole("heading", { name: "Apartment 1999" })).toBeVisible();
  const loading = page.getByRole("status");
  await expect(loading).toBeVisible();
  await expect(loading).toHaveText("Loading reservation…");
  await page.clock.runFor(350);
  await page.clock.resume();
  await expect(page.getByText("Fixture reservation: 7 nights")).toBeVisible();
  await checkAccessibility(page);

  const noteButton = page.getByRole("button", { name: "Preview a note" });
  await noteButton.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(page.locator("body > [data-slot=dialog-overlay] form")).toHaveAttribute(
    "method",
    "post",
  );
  const note = dialog.getByRole("textbox", { name: "Note" });
  await note.fill("   ");
  await dialog.getByRole("button", { name: "Preview note" }).click();
  await expect(dialog.getByRole("status")).toHaveText("Enter a note of 1–200 characters.");
  await note.fill("  Check the key box  ");
  await dialog.getByRole("button", { name: "Preview note" }).click();
  await expect(dialog.getByRole("status")).toHaveText("Preview: Check the key box");
  await checkAccessibility(page);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(noteButton).toBeFocused();

  const chart = page.getByRole("button", { name: "Show chart" });
  const preloaded = page.waitForResponse((response) => /\/assets\/chart-/.test(response.url()));
  await chart.hover();
  expect((await preloaded).ok()).toBe(true);
  await expect(page.getByRole("meter")).toHaveCount(0);
  await chart.click();
  await expect(page.getByRole("meter")).toBeVisible();
  await checkAccessibility(page);
});

test.describe("iOS WebKit", () => {
  test.use({
    hasTouch: true,
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
    viewport: { width: 390, height: 844 },
  });

  test("the dialog scroll lock applies its hashed style under CSP", async ({ page }) => {
    // React Aria detects iOS from the platform and caches the result before the app runs.
    await page.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, "platform", { get: () => "iPhone" });
      Object.defineProperty(Navigator.prototype, "userAgentData", { get: () => undefined });
    });
    await page.goto("/units/unit-1999");
    await page.getByRole("button", { name: "Preview a note" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.locator("[data-slot=dialog-content]")).toHaveCSS(
      "overscroll-behavior",
      "contain",
    );
  });
});

test.describe("phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("a long unbroken note stays inside the dialog", async ({ page }) => {
    await page.goto("/units/unit-1999");
    await page.getByRole("button", { name: "Preview a note" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "Note" }).fill("W".repeat(200));
    await dialog.getByRole("button", { name: "Preview note" }).click();
    const status = dialog.getByRole("status");
    await expect(status).toHaveText(`Preview: ${"W".repeat(200)}`);
    const modal = await page.locator("[data-slot=dialog-content]").boundingBox();
    const box = await status.boundingBox();
    if (!modal || !box) throw new Error("The dialog and its status must be visible");
    expect(modal.x + modal.width).toBeLessThanOrEqual(390);
    expect(box.x + box.width).toBeLessThanOrEqual(modal.x + modal.width);
  });

  test("the dialog skips its animation when motion is reduced", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/units/unit-1999");
    // The entering animation ends quickly, so record it when the overlay mounts.
    await page.evaluate(() => {
      new MutationObserver((_, observer) => {
        const content = document.querySelector("[data-slot=dialog-content]");
        const overlay = document.querySelector("[data-slot=dialog-overlay]");
        if (!content || !overlay) return;
        observer.disconnect();
        document.documentElement.dataset.dialogAnimation = [content, overlay]
          .map((element) => getComputedStyle(element).animationName)
          .join(" ");
      }).observe(document.body, { childList: true, subtree: true });
    });
    await page.getByRole("button", { name: "Preview a note" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-dialog-animation", "none none");
  });
});

test.describe("phone landscape", () => {
  test.use({ hasTouch: true, viewport: { width: 667, height: 320 } });

  test("a long note scrolls inside a dialog that fits the viewport", async ({ page }) => {
    await page.goto("/units/unit-1999");
    await page.getByRole("button", { name: "Preview a note" }).tap();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "Note" }).fill("W".repeat(200));
    const submit = dialog.getByRole("button", { name: "Preview note" });
    await submit.tap();
    const status = dialog.getByRole("status");
    await expect(status).toHaveText(`Preview: ${"W".repeat(200)}`);

    await expectInViewport(page.locator("[data-slot=dialog-content]"), 320);
    for (const target of [status, submit, dialog.getByRole("button", { name: "Close" })]) {
      await target.scrollIntoViewIfNeeded();
      await expectInViewport(target, 320);
    }
  });
});

test.describe("touch", () => {
  test.use({ hasTouch: true });

  test("cold touch navigation loads the list and selected unit", async ({ page }) => {
    await page.goto("/app");
    await page.getByRole("link", { name: "Browse units" }).tap();
    await page.getByRole("link", { name: "Apartment 0001" }).tap();
    await expect(page.getByRole("heading", { name: "Apartment 0001" })).toBeVisible();
    await expect(page.getByText("Fixture reservation: 1 night", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Show chart" }).tap();
    await expect(page.getByRole("meter")).toBeVisible();
  });

  test("touch targets are at least 44 px and the close button clears the title", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    // Without the entering zoom, the boxes have their final size when the dialog opens.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/app");
    const cta = await page.getByRole("link", { name: "Browse units" }).boundingBox();
    expect(cta?.height).toBeGreaterThanOrEqual(44);

    await page.goto("/units/unit-1999");
    await page.getByRole("button", { name: "Preview a note" }).tap();
    const close = await page
      .getByRole("dialog")
      .getByRole("button", { name: "Close" })
      .boundingBox();
    expect(close?.width).toBeGreaterThanOrEqual(44);
    expect(close?.height).toBeGreaterThanOrEqual(44);
    // A long title wraps at the header's content edge, so that edge must stay left of the button.
    const titleEdge = await page
      .locator("[data-slot=dialog-header]")
      .evaluate(
        (header) =>
          header.getBoundingClientRect().right -
          Number.parseFloat(getComputedStyle(header).paddingRight),
      );
    expect(titleEdge).toBeLessThanOrEqual(close?.x ?? 0);
  });
});

test("unknown unit IDs show a not-found page", async ({ page }) => {
  await page.goto("/units/unit-9999");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await checkAccessibility(page);
});

test("sampled vitals use route templates and tolerate the missing endpoint", async ({ page }) => {
  await page.addInitScript(() => {
    Math.random = () => 0.05;
  });
  const vitalsLoaded = page.waitForResponse((response) => /\/assets\/vitals-/.test(response.url()));
  await page.goto("/units/unit-1999");
  await expect(page.getByRole("heading", { name: "Apartment 1999" })).toBeVisible();
  expect((await vitalsLoaded).ok()).toBe(true);

  await page.getByRole("link", { name: "Units", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Units" })).toBeVisible();
  const beacon = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/vitals" &&
      response.request().postData()?.includes('"revisit-navigation"') === true,
  );
  await page.getByRole("searchbox").fill("Apartment 1999");
  await page.getByRole("link", { name: "Apartment 1999" }).click();
  const response = await beacon;
  expect(response.status()).toBe(404);
  expect(await response.request().headerValue("referer")).toBeNull();
  expect(response.request().postDataJSON()).toEqual({
    name: "revisit-navigation",
    value: expect.any(Number),
    route: "/units/$unitId",
    release: process.env.VITE_PUBLIC_RELEASE ?? "local",
  });
  await expect(page.getByRole("heading", { name: "Apartment 1999" })).toBeVisible();
});

test("buffered CLS uses the route rendered when it occurred during the vitals import", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Math.random = () => 0.05;
    window.PerformanceObserver = class extends PerformanceObserver {
      override observe(options: PerformanceObserverInit) {
        super.observe(options);
        if (options.type === "layout-shift" && options.buffered) {
          document.documentElement.dataset.clsObserverReady = "true";
        }
      }
    };
  });

  const releaseVitals = Promise.withResolvers<void>();
  await page.route("**/assets/vitals-*.js", async (route) => {
    await releaseVitals.promise;
    await route.continue();
  });
  const vitalsRequested = page.waitForRequest("**/assets/vitals-*.js");
  await page.goto("/units/unit-1999", { waitUntil: "commit" });
  await expect(page.getByRole("heading", { name: "Apartment 1999" })).toBeVisible();
  await vitalsRequested;

  // A programmatic click leaves the layout shift eligible for CLS.
  await page.getByRole("link", { name: "Units", exact: true }).dispatchEvent("click");
  await expect(page.getByRole("heading", { name: "Units" })).toBeVisible();
  await page.locator("main").evaluate(async (main) => {
    const shifted = Promise.withResolvers<void>();
    const observer = new PerformanceObserver((list) => {
      if (list.getEntries().some((entry) => "hadRecentInput" in entry && !entry.hadRecentInput)) {
        observer.disconnect();
        shifted.resolve();
      }
    });
    observer.observe({ type: "layout-shift" });
    requestAnimationFrame(() => requestAnimationFrame(() => (main.style.marginTop = "240px")));
    await shifted.promise;
  });

  await page.getByRole("link", { name: "Overview" }).dispatchEvent("click");
  await expect(page.getByRole("heading", { name: "Spare Key" })).toBeVisible();
  releaseVitals.resolve();
  await expect(page.locator("html")).toHaveAttribute("data-cls-observer-ready", "true");

  const clsBeacon = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/vitals" &&
      response.request().postData()?.includes('"CLS"') === true,
  );
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "hidden" });
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
  });
  const response = await clsBeacon;
  const metric = response.request().postDataJSON();
  expect(metric.route).toBe("/units/");
  expect(metric.value).toBeGreaterThan(0);
});
