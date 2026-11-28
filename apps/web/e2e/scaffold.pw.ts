import { AxeBuilder } from "@axe-core/playwright";
import { expect, test as base } from "@playwright/test";
import type { Page } from "@playwright/test";
import { csp } from "../scripts/serve";

async function checkAccessibility(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations).toEqual([]);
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

test("cold overview and warm navigation work under CSP with extracted CSS", async ({ page }) => {
  await page.addInitScript(() => {
    new PerformanceObserver((list) => {
      const entry = list.getEntries().at(-1);
      if (entry instanceof LargestContentfulPaint) {
        document.documentElement.dataset.lcp = entry.element?.tagName;
      }
    }).observe({ type: "largest-contentful-paint", buffered: true });
  });
  const response = await page.goto("/");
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
  await page.goto("/units/unit-1999", { waitUntil: "commit" });
  await expect(page.getByRole("heading", { name: "Apartment 1999" })).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("Loading reservation…");
  await expect(page.getByText("Fixture reservation: 7 nights")).toBeVisible();
  await checkAccessibility(page);

  const noteButton = page.getByRole("button", { name: "Preview a note" });
  await noteButton.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(page.locator("body > dialog form")).toHaveAttribute("method", "post");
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

test.describe("touch", () => {
  test.use({ hasTouch: true });

  test("cold touch navigation loads the list and selected unit", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: "Browse units" }).tap();
    await page.getByRole("link", { name: "Apartment 0001" }).tap();
    await expect(page.getByRole("heading", { name: "Apartment 0001" })).toBeVisible();
    await expect(page.getByText("Fixture reservation: 1 night", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Show chart" }).tap();
    await expect(page.getByRole("meter")).toBeVisible();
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
