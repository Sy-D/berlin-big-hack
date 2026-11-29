import { expect, type Page, test } from "@playwright/test";
import { csp } from "../scripts/serve";

// The built app is served with the production CSP from infra/gcp-vm/host/Caddyfile (scripts/serve.ts).
declare global {
  interface Window {
    reportCspViolation?: (directive: string) => void;
  }
}

async function collectCspMessages(page: Page): Promise<string[]> {
  const messages: string[] = [];
  page.on("console", (message) => {
    if (message.text().includes("Content Security Policy")) {
      messages.push(message.text());
    }
  });
  // A violation the page catches (zod's `new Function` probe) logs no CSP text, so the page reports every one itself.
  await page.exposeBinding("reportCspViolation", (_source, directive: string) => {
    messages.push(`CSP violation: ${directive}`);
  });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      window.reportCspViolation?.(event.violatedDirective);
    });
  });
  return messages;
}

test("serves the production CSP", async ({ request }) => {
  const response = await request.get("/proto/landing-prompt-neon");
  expect(response.headers()["content-security-policy"]).toBe(csp);
});

async function box(page: Page, selector: string) {
  const rect = await page.locator(selector).first().boundingBox();
  expect(rect).not.toBeNull();
  expect(rect?.width ?? 0).toBeGreaterThan(100);
  return { top: rect?.y ?? 0, bottom: (rect?.y ?? 0) + (rect?.height ?? 0) };
}

for (const viewport of [
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
]) {
  test(`first screen at ${viewport.width}x${viewport.height}: title, one apartment, examples, docked field`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    // Reduced motion skips the entrance rise, so everything is measured where it rests.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/proto/landing-prompt-neon");

    const title = await box(page, "h1");
    const unit = await box(page, "[data-hero-unit] img");
    const pills = await box(page, "[aria-label='Example guest reports']");
    const field = await box(page, "form");
    expect(unit.top).toBeGreaterThanOrEqual(title.bottom);
    expect(unit.bottom - unit.top).toBeGreaterThan(120);
    expect(pills.top).toBeGreaterThanOrEqual(unit.bottom);
    expect(field.top).toBeGreaterThanOrEqual(pills.bottom);
    expect(field.bottom).toBeGreaterThan(viewport.height - 40);
    expect(field.bottom).toBeLessThanOrEqual(viewport.height);
    await expect(page.getByRole("img", { name: "Unit 4, a one-bedroom apartment" })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
  });
}

test("the hero's apartment fades out on scroll; with reduced motion it cuts at once", async ({
  page,
}) => {
  const unit = page.getByRole("img", { name: "Unit 4, a one-bedroom apartment" });
  const opacity = () => unit.evaluate((el) => Number(getComputedStyle(el).opacity));

  await page.goto("/proto/landing-prompt-neon");
  await expect.poll(opacity).toBeGreaterThan(0.95);
  await page.mouse.wheel(0, 220);
  await expect.poll(opacity).toBeLessThan(0.95);
  await expect.poll(opacity).toBeGreaterThan(0.05);
  await page
    .getByRole("heading", { name: "Two cold showers, one building ticket" })
    .evaluate((el) => el.closest("section")?.scrollIntoView({ block: "center" }));
  await expect.poll(opacity).toBe(0);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/proto/landing-prompt-neon");
  await expect.poll(opacity).toBe(1);
  await page
    .getByRole("heading", { name: "Two cold showers, one building ticket" })
    .evaluate((el) => el.closest("section")?.scrollIntoView({ block: "center" }));
  // Reduced motion: one frame later the apartment is gone, with no values in between.
  await expect.poll(opacity, { timeout: 500 }).toBe(0);
});

test("a report turns the search into a chat: orb, then the triage card, under the production CSP", async ({
  page,
}) => {
  const cspMessages = await collectCspMessages(page);
  await page.goto("/proto/landing-prompt-neon");
  const heading = page.getByRole("heading", { level: 1 });

  const input = page.getByLabel("Describe the apartment problem");
  await input.fill("The shower drains slowly and the hot water is gone");
  await expect(page.getByRole("button", { name: "Clear" })).toBeVisible();
  await input.press("Enter");

  // The title steps aside, the bar moves to the bottom, the report and the thinking orb appear above it.
  await expect(page.getByText("The shower drains slowly and the hot water is gone")).toBeVisible();
  await expect(heading).toBeHidden();
  const thinking = page.getByTestId("thinking");
  await expect(thinking).toBeVisible();
  await expect(thinking).toContainText("Reading your report");
  await expect(input).toHaveValue("");

  const results = page.getByTestId("resolution-results");
  await expect(results).toBeVisible();
  await expect(thinking).toBeHidden();
  await expect(results).toContainText("Hot water and drainage");
  await expect(results).toContainText("Lukas Brenner");
  await expect(results).toContainText("the hot-water riser on floor 2");
  await expect(page.locator("main")).not.toContainText("riser-1");

  const bar = await box(page, "form");
  expect(bar.bottom).toBeGreaterThan((page.viewportSize()?.height ?? 0) - 60);

  // A second report stacks under the first.
  await input.fill("Wi-Fi is down in the apartment");
  await input.press("Enter");
  await expect(results).toContainText("Apartment Wi-Fi");
  await expect(page.getByText("Hot water and drainage")).toBeAttached();

  // Full screen, and Escape leaves it.
  await page.getByRole("button", { name: "Full screen" }).click();
  await expect(page.getByRole("button", { name: "Leave full screen" })).toBeVisible();
  // Nothing from the page below covers the full-screen chat.
  await expect(
    page.getByRole("heading", { name: "Two cold showers, one building ticket" }),
  ).not.toBeInViewport();
  await page.getByRole("button", { name: "Leave full screen" }).click({ trial: true });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Full screen" })).toBeVisible();

  // Close ends the chat, returns to the hero and keeps the chat in the list.
  await page.getByRole("button", { name: "Close the chat" }).click();
  await expect(results).toBeHidden();
  await expect(heading).toBeVisible();
  await expect(input).toBeFocused();
  const earlier = page.getByRole("button", { name: /^The shower drains slowly/ });
  await expect(earlier).toBeVisible();
  // The list survives a reload of the tab (sessionStorage, parsed with zod under the CSP).
  await page.reload();
  await expect(earlier).toBeVisible();
  await earlier.click();
  await expect(results).toContainText("Apartment Wi-Fi");
  await page.getByRole("button", { name: "Close the chat" }).click();

  // An example pill sends its text as the report.
  await page.getByRole("button", { name: "Wi-Fi is down in the apartment" }).click();
  await expect(results).toContainText("Apartment Wi-Fi");

  expect(cspMessages).toEqual([]);
});

test("the building story: 3D scene loads, the key-box demo counts down, the guest confirms", async ({
  page,
}) => {
  const cspMessages = await collectCspMessages(page);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/proto/landing-prompt-neon");

  // A riser report lights unit 4 and links to the building.
  await page
    .getByRole("button", { name: "The shower in unit 4 has been cold since last night" })
    .click();
  await page.getByRole("link", { name: "Follow in the building" }).click();
  await expect(
    page.getByRole("heading", { name: "Two cold showers, one building ticket" }),
  ).toBeInViewport();

  // Wide screens draw the three.js scene (no stills).
  await expect(page.locator("[data-immersive][data-ready]")).toBeAttached();
  await expect(page.locator("main canvas")).toBeVisible();

  await page
    .getByRole("heading", { name: "Straight to the bathroom stopcock" })
    .scrollIntoViewIfNeeded();
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByTestId("key-box-code")).toHaveText("4819#");
  await expect(page.getByText(/Hidden again in \d+ s/)).toBeVisible();

  await page.getByRole("button", { name: "Still cold" }).click();
  await expect(page.getByText("Job reopened")).toBeVisible();
  await page.getByRole("button", { name: "Ask again" }).click();
  await page.getByRole("button", { name: "Yes", exact: true }).click();
  await expect(page.getByText("Fixed and confirmed")).toBeVisible();
  await expect(page.getByRole("link", { name: "Open the app" })).toHaveAttribute("href", "/app");

  expect(errors).toEqual([]);
  expect(cspMessages).toEqual([]);
});

test("phones get stills instead of the 3D scene", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/proto/landing-prompt-neon");
  await expect(page.locator("main canvas")).toHaveCount(0);
  await expect(
    page.getByRole("img", { name: "Units 4 and 7 lit along the shared hot-water riser" }),
  ).toBeAttached();
});

test("the mic is disabled with a reason when the browser has no speech recognition", async ({
  page,
}) => {
  const cspMessages = await collectCspMessages(page);
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, "SpeechRecognition");
    Reflect.deleteProperty(window, "webkitSpeechRecognition");
  });
  await page.goto("/proto/landing-prompt-neon");

  const mic = page.getByRole("button", { name: "Voice input is not available in this browser" });
  await expect(mic).toBeVisible();
  await expect(mic).toBeDisabled();
  expect(cspMessages).toEqual([]);
});
