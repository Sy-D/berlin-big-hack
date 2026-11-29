import { expect, test } from "@playwright/test";

// Exact production CSP from infra/gcp-vm/host/Caddyfile
const PRODUCTION_CSP =
  "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; style-src-elem 'self' 'sha256-gYiS/BvZvRcK27JIXTuwhZ3hs2+VJ1X+2gUlE+farlg='; style-src-attr 'none'";

test("prompt-hero neon landing works under strict production CSP with zero violations", async ({
  page,
}) => {
  const cspMessages: string[] = [];
  page.on("console", (msg) => {
    const text = msg.text();
    if (text.includes("Content Security Policy")) {
      cspMessages.push(text);
    }
  });

  await page.route("**/*", async (route) => {
    const response = await route.fetch();
    const headers = {
      ...response.headers(),
      "content-security-policy": PRODUCTION_CSP,
    };
    await route.fulfill({ response, headers });
  });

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

  expect(cspMessages).toEqual([]);
});
