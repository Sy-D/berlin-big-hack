import { expect, type Page, test } from "@playwright/test";
import { csp } from "../scripts/serve";

// The built app is served with the production CSP from infra/gcp-vm/host/Caddyfile (scripts/serve.ts).
function collectCspMessages(page: Page): string[] {
  const messages: string[] = [];
  page.on("console", (message) => {
    if (message.text().includes("Content Security Policy")) {
      messages.push(message.text());
    }
  });
  return messages;
}

test("serves the production CSP", async ({ request }) => {
  const response = await request.get("/proto/landing-prompt-neon");
  expect(response.headers()["content-security-policy"]).toBe(csp);
});

for (const viewport of [
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
]) {
  test(`field sits on the vertical centre at ${viewport.width}x${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    // Reduced motion skips the entrance rise, so the field is measured where it rests.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/proto/landing-prompt-neon");
    const form = page
      .locator("form")
      .filter({ has: page.getByLabel("Describe the apartment problem") });
    await expect(form).toBeVisible();
    const box = await form.boundingBox();
    expect(box).not.toBeNull();
    const centre = (box?.y ?? 0) + (box?.height ?? 0) / 2;
    expect(Math.abs(centre - viewport.height / 2)).toBeLessThan(4);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
  });
}

test("a report turns the search into a chat: orb, then the triage card, under the production CSP", async ({
  page,
}) => {
  const cspMessages = collectCspMessages(page);
  await page.goto("/proto/landing-prompt-neon");

  const input = page.getByLabel("Describe the apartment problem");
  await input.fill("The shower drains slowly and the hot water is gone");
  await expect(page.getByRole("button", { name: "Clear" })).toBeVisible();
  await input.press("Enter");

  // The bar moves to the bottom of the hero; the report and the thinking orb appear above it.
  await expect(page.getByText("The shower drains slowly and the hot water is gone")).toBeVisible();
  const thinking = page.getByTestId("thinking");
  await expect(thinking).toBeVisible();
  await expect(thinking).toContainText("Reading your report");
  await expect(input).toHaveValue("");

  const results = page.getByTestId("resolution-results");
  await expect(results).toBeVisible();
  await expect(thinking).toBeHidden();
  await expect(results).toContainText("Hot water and drainage");
  await expect(results).toContainText("Lukas Brenner");

  const bar = await page.locator("form").boundingBox();
  const viewport = page.viewportSize();
  expect((bar?.y ?? 0) + (bar?.height ?? 0)).toBeGreaterThan((viewport?.height ?? 0) - 60);

  // A second report stacks under the first.
  await input.fill("Wi-Fi is down in the apartment");
  await input.press("Enter");
  await expect(results).toContainText("Apartment Wi-Fi");
  await expect(page.getByText("Hot water and drainage")).toBeAttached();

  await page.getByRole("button", { name: "New report" }).click();
  await expect(results).toBeHidden();
  await expect(input).toBeFocused();

  // An example pill sends its text as the report; the empty field sends the example on screen.
  await page.getByRole("button", { name: "Wi-Fi is down in the apartment" }).click();
  await expect(results).toContainText("Apartment Wi-Fi");

  expect(cspMessages).toEqual([]);
});

test("the building story: 3D scene loads, the key-box demo counts down, the guest confirms", async ({
  page,
}) => {
  const cspMessages = collectCspMessages(page);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/proto/landing-prompt-neon");

  // A riser report lights unit 4 and links to the building.
  await page.getByRole("button", { name: "No hot water in the shower" }).click();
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
  await expect(page.getByRole("link", { name: "Open the app" })).toHaveAttribute("href", "/");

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
  const cspMessages = collectCspMessages(page);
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
