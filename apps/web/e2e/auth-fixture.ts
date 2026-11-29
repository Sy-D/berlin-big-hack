import { AxeBuilder } from "@axe-core/playwright";
import { expect, test as base } from "@playwright/test";
import type { Page } from "@playwright/test";
import { authOrigin } from "../scripts/auth-e2e";

// Shared by the auth test files. Not a test file itself: its name does not match `*.auth.ts`.

export async function checkAccessibility(page: Page) {
  // A dialog that is still fading in has blended colours, which axe reads as low contrast.
  await page.evaluate(() =>
    Promise.allSettled(
      document
        .getAnimations()
        // The landing has looping animations; those never finish and do not fade anything in.
        .filter((animation) => animation.effect?.getComputedTiming().endTime !== Infinity)
        // A cancelled animation rejects its promise, which is as good as finished here.
        .map((animation) => animation.finished),
    ),
  );
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations).toEqual([]);
}

// Every test fails on a CSP violation, a console error or a 4xx/5xx that it did not expect.
export const test = base.extend<{ allowedFailures: string[] }>({
  allowedFailures: [[], { option: true }],
  page: async ({ page, allowedFailures }, use) => {
    // Compared against the route template: a ticket id in the path is written as `:id`.
    const allowed = (url: string) =>
      ["/api/vitals", ...allowedFailures].includes(
        new URL(url || authOrigin).pathname.replace(/[0-9a-f-]{36}/, ":id"),
      );
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() !== "error") return;
      if (!allowed(message.location().url)) errors.push(message.text());
    });
    page.on("response", (response) => {
      const { pathname } = new URL(response.url());
      if (response.status() >= 400 && !allowed(response.url())) {
        errors.push(`${response.status()} ${pathname}`);
      }
    });
    await page.addInitScript(() => {
      document.addEventListener("securitypolicyviolation", (event) => {
        document.documentElement.dataset.cspViolation = event.violatedDirective;
      });
    });
    await use(page);
    await expect(page.locator("[data-csp-violation]")).toHaveCount(0);
    expect(errors).toEqual([]);
  },
});
