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

test("a guest report shows the thinking orb, then the triage card, under the production CSP", async ({
  page,
}) => {
  const cspMessages = collectCspMessages(page);
  await page.goto("/proto/landing-prompt-neon");

  const input = page.getByLabel("Describe the apartment problem");
  await input.fill("The shower drains slowly and the hot water is gone");
  await expect(page.getByRole("button", { name: "Clear" })).toBeVisible();
  await input.press("Enter");

  const thinking = page.getByTestId("thinking");
  await expect(thinking).toBeVisible();
  await expect(thinking).toContainText("Reading your report");

  const results = page.getByTestId("resolution-results");
  await expect(results).toBeVisible();
  await expect(thinking).toBeHidden();
  await expect(results).toContainText("Hot water and drainage");
  await expect(results).toContainText("Lukas Brenner");

  await page.getByRole("button", { name: "New report" }).click();
  await expect(results).toBeHidden();
  await expect(input).toHaveValue("");
  await expect(input).toBeFocused();

  // An example chip sends its text as the report.
  await page.getByRole("button", { name: "Wi-Fi is down in the apartment" }).click();
  await expect(results).toContainText("Apartment Wi-Fi");

  expect(cspMessages).toEqual([]);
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
