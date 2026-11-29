import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { csp } from "../scripts/serve";

// The built app is served with the production CSP from infra/gcp-vm/host/Caddyfile (scripts/serve.ts).
function watchConsole(page: Page) {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.text().includes("Content Security Policy")) problems.push(message.text());
  });
  page.on("pageerror", (error) => problems.push(error.message));
  return problems;
}

for (const viewport of [
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
]) {
  test(`a riser marked from the list travels with the message at ${viewport.width}x${viewport.height}`, async ({
    page,
  }) => {
    const problems = watchConsole(page);
    await page.setViewportSize(viewport);
    await page.goto("/");

    // The model draws (or a still stands in without WebGL 2); the list next to it is the keyboard way in.
    await expect(
      page.locator('section[aria-label="The building"]:is([data-ready], [data-fallback])'),
    ).toBeAttached();
    const riser = page.getByRole("button", { name: "Riser in Unit 4", exact: true });
    await riser.focus();
    await page.keyboard.press("Enter");
    await expect(riser).toHaveAttribute("aria-pressed", "true");

    const composer = page.getByRole("list", { name: "Parts sent with your message" });
    await expect(composer).toContainText("Riser in Unit 4");
    await expect(composer).toContainText("Not working");

    await page
      .getByLabel("Describe the apartment problem")
      .fill("The shower has been cold since this morning");
    await page.getByRole("button", { name: "Send problem" }).click();

    // The chip moved from the field into the sent message.
    const sent = page.getByTestId("sent-message").last();
    await expect(sent).toContainText("The shower has been cold since this morning");
    await expect(sent.getByRole("list", { name: "Marked parts" })).toContainText("Riser in Unit 4");
    await expect(page.getByRole("button", { name: "Remove Riser in Unit 4" })).toHaveCount(0);
    await expect(riser).toHaveAttribute("aria-pressed", "false");

    const reply = page.getByTestId("reply").last();
    await expect(reply).toContainText("One ticket for Units 4 and 7");
    await expect(reply).toContainText("Riser in Unit 4");
    await expect(reply).toContainText("Lukas Brenner");

    // The field stays docked at the bottom of the chat.
    const field = await page.locator("form").boundingBox();
    expect((field?.y ?? 0) + (field?.height ?? 0)).toBeGreaterThan(viewport.height - 40);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
    expect(problems).toEqual([]);
  });
}

test("a chip removed from the field clears the mark in the list", async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto("/");
  await page.getByRole("radio", { name: "Needs attention" }).check();
  const keyBox = page.getByRole("button", { name: "Key box of Unit 4", exact: true });
  await keyBox.click();
  await expect(page.getByRole("list", { name: "Parts sent with your message" })).toContainText(
    "Needs attention",
  );
  await page.getByRole("button", { name: "Remove Key box of Unit 4" }).click();
  await expect(keyBox).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("list", { name: "Parts sent with your message" })).toHaveCount(0);
  expect(problems).toEqual([]);
});

test("the landing page is served at / with the production CSP, and the prototype address forwards there", async ({
  page,
}) => {
  const response = await page.goto("/");
  expect(response?.headers()["content-security-policy"]).toBe(csp);
  await expect(page.getByRole("heading", { level: 1, name: "Spare Key" })).toBeVisible();
  // The units list stays reachable, but the landing page does not link to it.
  await expect(page.locator('a[href^="/units"]')).toHaveCount(0);
  await page.goto("/proto/landing-split");
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/units");
  await expect(page.getByRole("status")).toHaveText("Showing 1–50 of 2000 units");
});

test("the top bar keeps a slot free at the top right for the Log in button", async ({ page }) => {
  await page.goto("/");
  const slot = await page.locator("[data-slot=account]").boundingBox();
  const viewport = page.viewportSize();
  expect(slot).not.toBeNull();
  expect((slot?.x ?? 0) + (slot?.width ?? 0)).toBeGreaterThan((viewport?.width ?? 0) - 40);
  expect(slot?.y ?? 100).toBeLessThan(20);
});

test("the landing page passes axe before and after a report", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const audit = () =>
    new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .exclude("canvas")
      .analyze();
  expect((await audit()).violations).toEqual([]);
  await page.getByRole("button", { name: "Riser in Unit 4", exact: true }).click();
  await page.getByRole("button", { name: "No hot water in the shower" }).click();
  await expect(page.getByTestId("reply")).toBeVisible();
  expect((await audit()).violations).toEqual([]);
});

for (const [text, ticket] of [
  ["I can't get the key box to open", "Getting into Unit 2"],
  ["The kitchen sink is dripping onto the floor", "Plumbing in Unit 6"],
  ["Something smells odd in here", "A host checks in"],
] as const) {
  test(`a message with nothing marked still gets a ticket: ${ticket}`, async ({ page }) => {
    const problems = watchConsole(page);
    await page.goto("/");
    await page.getByLabel("Describe the apartment problem").fill(text);
    await page.getByRole("button", { name: "Send problem" }).click();
    const reply = page.getByTestId("reply");
    await expect(reply).toContainText(ticket);
    await expect(reply).toContainText("mark the part in the building");
    await expect(reply).not.toContainText("Show me where it is first");
    expect(problems).toEqual([]);
  });
}

test("an example pill is triaged from its words; the chat closes into earlier reports and opens again", async ({
  page,
}) => {
  const problems = watchConsole(page);
  await page.goto("/");
  await page.getByRole("button", { name: "No hot water in the shower" }).click();
  await expect(page.getByTestId("thinking")).toBeVisible();
  const reply = page.getByTestId("reply");
  await expect(reply).toContainText("From your message this sounds like Riser in Unit 4");
  await expect(reply).toContainText("One ticket for Units 4 and 7");

  await page.getByRole("button", { name: "Full screen" }).click();
  await expect(page.getByRole("region", { name: "The building" })).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("region", { name: "The building" })).toBeVisible();

  await page.getByRole("button", { name: "Close the chat" }).click();
  await expect(page.getByTestId("reply")).toHaveCount(0);
  // The earlier chat is listed with its time under the pills.
  await page.getByRole("button", { name: /^No hot water in the shower \d{2}:\d{2}$/ }).click();
  await expect(page.getByTestId("reply")).toBeVisible();
  expect(problems).toEqual([]);
});

test("another apartment from the picker lists its own parts", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("combobox", { name: "Apartment" }).selectOption("5");
  await expect(page.getByRole("list", { name: "Parts of Unit 5" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Stopcock in Unit 5" })).toBeVisible();
  // Unit 5 is not on the shared riser.
  await expect(page.getByRole("button", { name: "Riser in Unit 5" })).toHaveCount(0);
});

test("the model takes clicks: the first opens an apartment, the next marks inside it", async ({
  page,
}) => {
  await page.goto("/");
  const canvas = page.locator("section[data-ready] canvas");
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  if (!box) throw new Error("No canvas");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByRole("button", { name: "Show the whole building" })).toBeVisible();
  const picker = page.getByRole("combobox", { name: "Apartment" });
  const unitId = await picker.inputValue();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByRole("list", { name: "Parts sent with your message" })).toContainText(
    `Unit ${unitId}`,
  );
});
