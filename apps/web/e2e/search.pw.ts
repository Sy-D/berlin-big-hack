import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

// The built app is served with the production CSP (scripts/serve.ts). A violation is caught twice: the browser's
// console message and the securitypolicyviolation event, which also fires for reports the console might not show.
async function watchProblems(page: Page) {
  const problems: string[] = [];
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      console.error(`securitypolicyviolation ${event.violatedDirective} ${event.blockedURI}`);
    });
  });
  page.on("console", (message) => {
    const text = message.text();
    if (text.includes("Content Security Policy") || text.startsWith("securitypolicyviolation")) {
      problems.push(text);
    }
  });
  page.on("pageerror", (error) => problems.push(error.message));
  return problems;
}

const output = (page: Page) => page.getByTestId("selection");

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]) {
  test(`type, filter by status and pick a result at ${viewport.width}x${viewport.height}`, async ({
    page,
  }) => {
    const problems = await watchProblems(page);
    await page.setViewportSize(viewport);
    await page.goto("/proto/search");

    const field = page.getByRole("combobox", {
      name: "Search cities, buildings, units and tickets",
    });
    await field.click();
    await field.pressSequentially("Unit 4");
    const results = page.getByRole("listbox");
    await expect(results.getByRole("group", { name: "Units" }).getByRole("option")).toHaveCount(4);
    await expect(page.getByRole("option", { name: /^Key box code did not work/ })).toBeVisible();

    // A tap outside closes the list (on a phone it covers the filters).
    await page.getByRole("heading", { level: 1, includeHidden: true }).click();
    await expect(results).toHaveCount(0);
    await page.getByRole("button", { name: /^Status/ }).click();
    const open = page.getByRole("menuitemcheckbox", { name: "Open" });
    await open.click();
    await expect(open).toHaveAttribute("aria-checked", "true");
    // Toggling keeps the menu open; Escape closes it.
    await expect(page.getByRole("menu")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(page.getByRole("grid", { name: "Active filters" })).toContainText("Status: Open");

    // The field kept the query; the fixed Key box ticket is gone.
    await expect(field).toHaveValue("Unit 4");
    await field.click();
    await expect(page.getByRole("option", { name: /^No hot water in the shower/ })).toBeVisible();
    await expect(page.getByRole("option", { name: /^Key box code did not work/ })).toHaveCount(0);
    await expect(results.getByRole("group", { name: "Units" }).getByRole("option")).toHaveCount(1);

    await page.getByRole("option", { name: /^Unit 4 Kastanienallee 12/ }).click();
    await expect(output(page)).toHaveText('{"kind":"unit","id":"berlin-demo/4"}');
    await expect(field).toHaveValue("Unit 4, Kastanienallee 12");

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
    expect(problems).toEqual([]);
  });
}

test("the same job with the keyboard only", async ({ page }) => {
  const problems = await watchProblems(page);
  await page.goto("/proto/search");
  const field = page.getByRole("combobox", { name: "Search cities, buildings, units and tickets" });
  await expect(field).toBeVisible();
  // Past the shell's navigation to the field.
  for (let step = 0; step < 5; step += 1) {
    await page.keyboard.press("Tab");
    if (await field.evaluate((element) => element === document.activeElement)) break;
  }
  await expect(field).toBeFocused();
  await page.keyboard.type("Unit 4");
  await expect(page.getByRole("option", { name: /^Key box code did not work/ })).toBeVisible();

  // Tab leaves the field for its clear button, then the filters: City, Building, Status.
  for (let step = 0; step < 4; step += 1) await page.keyboard.press("Tab");
  const status = page.getByRole("button", { name: /^Status/ });
  await expect(status).toBeFocused();
  await page.keyboard.press("Enter");
  const open = page.getByRole("menuitemcheckbox", { name: "Open" });
  await expect(open).toBeFocused();
  await page.keyboard.press("Space");
  await expect(open).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  await expect(status).toBeFocused();
  await expect(status).toHaveAccessibleName("Status 1 chosen");

  // Back to the field: ArrowDown opens the list on its first result, Enter picks it.
  for (let step = 0; step < 4; step += 1) await page.keyboard.press("Shift+Tab");
  await expect(field).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("option", { name: /^Key box code did not work/ })).toHaveCount(0);
  await expect(page.getByRole("option", { name: /^Unit 4 Kastanienallee 12/ })).toHaveAttribute(
    "data-focused",
    "true",
  );
  await page.keyboard.press("Enter");
  await expect(output(page)).toHaveText('{"kind":"unit","id":"berlin-demo/4"}');

  // Past the clear button and the five filters, the chip list; Backspace removes the chip.
  for (let step = 0; step < 7; step += 1) await page.keyboard.press("Tab");
  const chip = page.getByRole("row", { name: "Status: Open" });
  await expect(chip).toBeFocused();
  await page.keyboard.press("Backspace");
  await expect(page.getByRole("grid", { name: "Active filters" })).toHaveCount(0);
  // With the last chip gone, focus returns to the field.
  await expect(field).toBeFocused();
  expect(problems).toEqual([]);
});

test("a unit's hover card opens on keyboard focus and takes a report", async ({ page }) => {
  const problems = await watchProblems(page);
  await page.goto("/proto/search");
  const unit = page.getByRole("button", { name: /^Unit 4/ });
  await expect(unit).toBeVisible();
  for (let step = 0; step < 20; step += 1) {
    await page.keyboard.press("Tab");
    const focused = await page.evaluate(() => document.activeElement?.textContent ?? "");
    if (focused.startsWith("Unit 4")) break;
  }
  await expect(unit).toBeFocused();
  // It opens after the delay, so tabbing past does not open every card.
  const card = page.getByRole("dialog", { name: "Unit 4 in Kastanienallee 12" });
  await expect(card).toBeVisible();
  await expect(card).toContainText("Not guest-ready");
  await expect(card).toContainText("Open issues1");
  await page.keyboard.press("Tab");
  await expect(card.getByRole("button", { name: "Report a problem" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("report")).toHaveText(
    "Reporting a problem in Unit 4, Kastanienallee 12",
  );
  await expect(card).toHaveCount(0);
  expect(problems).toEqual([]);
});

test("a unit's hover card opens on hover; the unit itself selects", async ({ page }) => {
  const problems = await watchProblems(page);
  await page.goto("/proto/search");
  const unit = page.getByRole("button", { name: /^Unit 9/ });
  await expect(unit).toBeVisible();
  // React Aria opens previews on hover only once the pointer has been used on the mounted page.
  await page.mouse.click(5, 5);
  // A popover closes when the page scrolls, so the unit is brought into view before the pointer arrives.
  await unit.scrollIntoViewIfNeeded();
  await unit.hover();
  const card = page.getByRole("dialog", { name: "Unit 9 in Kastanienallee 12" });
  await expect(card).toContainText("Guest-ready");
  await expect(card).toContainText("Open issues0");
  await unit.click();
  await expect(output(page)).toHaveText('{"kind":"unit","id":"berlin-demo/9"}');
  expect(problems).toEqual([]);
});

test("Clear all removes every chip and hands focus back to the field", async ({ page }) => {
  await page.goto("/proto/search");
  await page.getByRole("button", { name: /^Problem/ }).click();
  await page.getByRole("menuitemcheckbox", { name: "Leak" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Heating" }).click();
  await page.keyboard.press("Escape");
  const chips = page.getByRole("grid", { name: "Active filters" });
  await expect(chips.getByRole("row")).toHaveCount(2);
  const clear = page.getByRole("button", { name: "Clear all" });
  await clear.focus();
  await page.keyboard.press("Enter");
  await expect(chips).toHaveCount(0);
  await expect(
    page.getByRole("combobox", { name: "Search cities, buildings, units and tickets" }),
  ).toBeFocused();
});

test("nothing found says why and how to widen the search", async ({ page }) => {
  await page.goto("/proto/search");
  const field = page.getByRole("combobox", { name: "Search cities, buildings, units and tickets" });
  await field.click();
  await field.pressSequentially("Unit 49");
  await expect(page.getByText("Nothing matches “Unit 49”")).toBeVisible();
  await expect(page.getByText("Try a unit number, a street or a ticket number")).toBeVisible();
});

test("the search page passes axe with the results open and with a menu open", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/proto/search");
  const tags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
  const audit = () => new AxeBuilder({ page }).withTags(tags).analyze();
  // While a list or menu is open, React Aria hides the rest of the page from assistive tech (aria-hidden), so
  // those states are audited inside the popover.
  const auditPopover = () =>
    new AxeBuilder({ page }).withTags(tags).include("[data-slot=popover]").analyze();
  expect((await audit()).violations).toEqual([]);
  const field = page.getByRole("combobox", { name: "Search cities, buildings, units and tickets" });
  await field.click();
  await field.pressSequentially("Kastanien");
  await expect(page.getByRole("listbox")).toBeVisible();
  expect((await auditPopover()).violations).toEqual([]);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Problem/ }).click();
  await expect(page.getByRole("menu")).toBeVisible();
  expect((await auditPopover()).violations).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  expect((await audit()).violations).toEqual([]);
});
