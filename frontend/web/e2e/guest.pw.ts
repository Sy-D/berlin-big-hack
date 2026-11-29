import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page, test as base } from "@playwright/test";
import { shownDigits } from "./rolling-number";

declare global {
  interface Window {
    reportCspViolation?: (directive: string) => void;
  }
}

// The built app is served with the production CSP from deploy/gcp-vm/host/Caddyfile (scripts/serve.ts). Every test
// fails on a CSP message, a CSP violation the page reports or a page error.
const test = base.extend<{ cleanConsole: void }>({
  cleanConsole: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on("console", (message) => {
        if (message.text().includes("Content Security Policy")) problems.push(message.text());
      });
      page.on("pageerror", (error) => problems.push(error.message));
      await page.exposeBinding("reportCspViolation", (_source, directive: string) => {
        problems.push(`CSP violation: ${directive}`);
      });
      await page.addInitScript(() => {
        document.addEventListener("securitypolicyviolation", (event) => {
          window.reportCspViolation?.(event.violatedDirective);
        });
      });
      await use();
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});

function stat(page: Page, label: string) {
  return page.getByRole("listitem").filter({ hasText: label });
}

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`a report turns the hero into a chat: orb, then the triage card, at ${viewport.width}x${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto("/guest");

    const heading = page.getByRole("heading", {
      level: 1,
      name: "Hi, what needs fixing in your apartment?",
    });
    await expect(heading).toBeVisible();
    await expect(page.getByRole("img", { name: "Unit 4, a one-bedroom apartment" })).toBeVisible();
    await expect(page.getByRole("group", { name: "Example guest reports" })).toBeVisible();

    // The field is docked at the bottom of the first screen.
    const form = page.locator("form");
    const docked = await form.boundingBox();
    expect((docked?.y ?? 0) + (docked?.height ?? 0)).toBeGreaterThan(viewport.height - 48);

    await page
      .getByLabel("Describe the apartment problem")
      .fill("The shower in unit 4 has been cold since last night");
    await page.getByRole("button", { name: "Send problem" }).click();

    // SpareKey reads the report first, then answers with the triage card above the field.
    await expect(page.getByTestId("thinking")).toBeVisible();
    await expect(page.getByTestId("thinking").locator("svg, canvas").first()).toBeAttached();
    const card = page.getByTestId("triage-card");
    await expect(card).toBeVisible();
    await expect(page.getByTestId("thinking")).toHaveCount(0);
    await expect(card).toContainText("Hot water and drainage");
    await expect(card).toContainText("Lukas Brenner");
    await expect(heading).toBeHidden();

    // The field stays docked, and the conversation ends above it.
    const after = await form.boundingBox();
    expect((after?.y ?? 0) + (after?.height ?? 0)).toBeGreaterThan(viewport.height - 48);
    const log = await page.getByRole("log", { name: "Conversation" }).boundingBox();
    expect((log?.y ?? 0) + (log?.height ?? 0)).toBeLessThanOrEqual(after?.y ?? 0);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
  });
}

test("an example pill sends its report; full screen, Escape and earlier reports work", async ({
  page,
}) => {
  await page.goto("/guest");
  await page.getByRole("button", { name: "The key box at the front door won't open" }).click();
  await expect(page.getByTestId("triage-card")).toContainText("Entry and key box");

  await page.getByRole("button", { name: "Full screen" }).click();
  await expect(page.getByRole("button", { name: "Leave full screen" })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Two cold showers, one building ticket" }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Full screen" })).toBeVisible();

  await page.getByRole("button", { name: "Close the chat" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const earlier = page.getByRole("button", { name: /The key box at the front door won't open/ });
  await expect(earlier.first()).toBeVisible();
  await expect(page.getByLabel("Describe the apartment problem")).toBeFocused();
});

test("the guest flow passes axe before and after a report", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/guest");
  const axe = () => new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect((await axe()).violations).toEqual([]);
  await page.getByRole("button", { name: "Wi-Fi is down in the apartment" }).click();
  await expect(page.getByTestId("triage-card")).toBeVisible();
  expect((await axe()).violations).toEqual([]);
});

test("the story below shows the key box for 60 seconds and asks the guest to confirm", async ({
  page,
}) => {
  await page.goto("/guest");
  await page
    .getByRole("heading", { name: "Two cold showers, one building ticket" })
    .scrollIntoViewIfNeeded();
  await expect(page.getByText("One ticket for Units 4 and 7")).toBeVisible();

  const verify = page.getByRole("button", { name: "Verify" });
  await verify.scrollIntoViewIfNeeded();
  await verify.click();
  await expect(page.getByTestId("key-box-code")).toHaveText("4819#");
  await expect(page.getByText(/Hidden again in \d+ s/)).toBeVisible();

  const yes = page.getByRole("button", { name: "Yes, it's back" });
  await yes.scrollIntoViewIfNeeded();
  await yes.click();
  await expect(page.getByText("Fixed and confirmed")).toBeVisible();
  await page.getByRole("button", { name: "Ask again" }).click();
  await page.getByRole("button", { name: "Still cold" }).click();
  await expect(page.getByText("Job reopened")).toBeVisible();
});

test("the numbers roll to their values once scrolled into view", async ({ page }) => {
  await page.goto("/guest");
  const minutes = stat(page, "From the second report to the plumber at the door");
  // Below the fold the reels wait at zero; screen readers already get the value.
  expect(await shownDigits(minutes)).toBe("00");
  await expect(minutes).toContainText("22 min");

  await minutes.scrollIntoViewIfNeeded();
  await expect.poll(() => shownDigits(minutes)).toBe("22");
  await expect.poll(() => shownDigits(stat(page, "Key-box code on screen"))).toBe("60");
});

test("reduced motion shows the final numbers and words at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/guest");
  // Nothing scrolled: the values are already there, and nothing waits hidden for the scroll.
  expect(await shownDigits(stat(page, "Key-box code on screen"))).toBe("60");
  await expect(page.locator("[data-reveal]")).toHaveCount(0);
  await expect(page.locator("[data-scroll-words]")).toHaveCount(0);
});

test("the statement inks word by word as it scrolls up, and panels rise in", async ({ page }) => {
  await page.goto("/guest");
  const statement = page.getByRole("region", { name: "How SpareKey handles it" }).locator("p");
  await expect(statement).toHaveAttribute("data-scroll-words", "");
  const words = statement.locator("[data-word]");
  const total = await words.count();
  expect(await statement.locator("[data-inked]").count()).toBeLessThan(total);

  const panel = page.locator("[data-reveal]").first();
  await expect(panel).toHaveAttribute("data-reveal", "armed");

  await page.mouse.wheel(0, 900);
  await expect.poll(() => statement.locator("[data-inked]").count()).toBe(total);
  // A jump to the end reveals everything passed on the way.
  await page.keyboard.press("End");
  await expect(page.locator('[data-reveal="armed"]')).toHaveCount(0);
});
