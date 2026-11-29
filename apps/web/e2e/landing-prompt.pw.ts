import { AxeBuilder } from "@axe-core/playwright";
import { expect, test as base } from "@playwright/test";
import type { Page } from "@playwright/test";

const route = "/proto/landing-prompt";

async function checkAccessibility(page: Page) {
  // Cards rise in with opacity and blur; axe would read their colours mid-animation.
  // The focus beam loops forever, so only finite animations are awaited.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
        .map(({ finished }) => finished),
    ),
  );
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations).toEqual([]);
}

/** Fails the test on any CSP violation, page error, console error or failed request. */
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

test("a guest types a problem, presses Enter and follows it to fixed", async ({ page }) => {
  await page.goto(route);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hi, what needs fixing?");
  await expect(page.getByRole("heading", { level: 1 })).toHaveCSS(
    "font-family",
    /Instrument Serif/,
  );
  await checkAccessibility(page);

  const field = page.getByRole("textbox", { name: "Describe the problem" });
  await field.fill("The shower drains slowly and the hot water is gone");
  await field.press("Enter");

  const log = page.getByRole("log", { name: "Your report" });
  await expect(log.getByText("The shower drains slowly and the hot water is gone")).toBeVisible();
  await expect(log.getByRole("article", { name: "Spare Key" })).toContainText(
    "Is the water cold at the sink too?",
  );
  await expect(field).toHaveValue("");

  await log.getByRole("button", { name: "Yes, cold there too" }).click();
  const operator = log.getByRole("article", { name: "Operator" });
  await expect(operator).toContainText("Unit 4");
  await expect(page.getByRole("button", { name: "Approve Units 4 and 7" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(operator).toContainText("Units 4 and 7");

  const technician = log.getByRole("article", { name: "Technician" });
  await expect(technician).not.toContainText("4819");
  await technician.getByRole("button", { name: "Confirm and show code" }).click();
  await expect(technician).toContainText("4819");
  await technician.getByRole("button", { name: "Mark the work complete" }).click();

  await expect(log).toContainText("Is the hot water back?");
  await log.getByRole("button", { name: "Still cold" }).click();
  await expect(log).toContainText("The ticket is open again");
  await checkAccessibility(page);

  await log.getByRole("button", { name: "Start over" }).click();
  await expect(log).toHaveCount(0);
  await expect(field).toBeFocused();
  await expect(page.getByRole("button", { name: "No hot water in the shower" })).toBeVisible();
});

test("Shift+Enter adds a line and the pill turns into a box", async ({ page }) => {
  await page.goto(route);
  const field = page.getByRole("textbox", { name: "Describe the problem" });
  await field.fill("The shower is cold");
  await field.press("Shift+Enter");
  await field.pressSequentially("and the sink too");
  await expect(field).toHaveValue("The shower is cold\nand the sink too");
  await expect(page.getByRole("log")).toHaveCount(0);
  await expect(page.locator("[data-tall] div:has(> textarea)")).toHaveCSS("border-radius", "28px");
});

test("a report without a playbook goes to a person", async ({ page }) => {
  await page.goto(route);
  await page.getByRole("button", { name: "Wi-Fi is down" }).click();
  const log = page.getByRole("log", { name: "Your report" });
  await expect(log).toContainText("No playbook covers this yet");
  await log.getByRole("button", { name: "See the hot-water example" }).click();
  await expect(log).toContainText("Is the water cold at the sink too?");
});

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce", viewport: { width: 390, height: 844 } });

  test("cards crossfade in and nothing scrolls sideways on a phone", async ({ page }) => {
    await page.goto(route);
    await page.getByRole("button", { name: "Key box won't open" }).click();
    const card = page.getByRole("article", { name: "Spare Key" });
    await expect(card).toContainText("needs a verified identity");
    await expect(card).toHaveCSS("animation-name", /fade/);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
    await checkAccessibility(page);
  });
});
