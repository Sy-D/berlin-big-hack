import { expect, test } from "@playwright/test";

// Launch flags force a browser of their own, so this case has its own file.
test.use({
  viewport: { width: 1280, height: 800 },
  launchOptions: { args: ["--disable-webgl", "--disable-webgl2"] },
});

test("without WebGL 2 the sign-in dialog shows the still picture and loads no 3D model", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (request) => requests.push(new URL(request.url()).pathname));
  await page.goto("/proto/auth");
  expect(await page.evaluate(() => document.createElement("canvas").getContext("webgl2"))).toBe(
    null,
  );
  await page.getByRole("button", { name: "Log in" }).click();
  const visual = page.locator("[data-slot=login-visual]");
  await expect(visual.locator("img")).toBeVisible();
  await expect.poll(() => requests.includes("/models/apartment_unit.png")).toBe(true);
  await expect(visual).toHaveAttribute("data-model", "still");
  expect(requests).not.toContain("/models/apartment.glb");
});
