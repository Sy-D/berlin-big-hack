import { expect, test } from "@playwright/test";

test("prompt-hero neon landing submits a guest problem and shows the resolution flow", async ({
  page,
}) => {
  await page.goto("/proto/landing-prompt-neon");

  const input = page.getByLabel("Describe the apartment problem");
  await expect(input).toBeVisible();

  await input.fill("The shower drains slowly and the hot water is gone");
  await input.press("Enter");

  const results = page.getByTestId("resolution-results");
  await expect(results).toBeVisible();
  await expect(results).toContainText("Hot water and drainage");

  await page.getByRole("button", { name: /Dispatch technician/i }).click();
  await expect(results).toContainText("4819#");

  await page.getByRole("button", { name: /Technician finished/i }).click();
  await expect(results).toContainText("Is the hot water back?");

  await page.getByRole("button", { name: "Yes" }).click();
  await expect(results).toContainText("Fixed & confirmed");

  // Switch to Direction B (Product) and verify the darker variant renders.
  await page.getByRole("button", { name: "Product" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "What needs fixing in your apartment?",
  );
});
