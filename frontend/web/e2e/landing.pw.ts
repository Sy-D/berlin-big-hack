import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page, test as base } from "@playwright/test";
import { csp } from "../scripts/serve";
import { shownDigits } from "./rolling-number";

declare global {
  interface Window {
    reportCspViolation?: (directive: string) => void;
  }
}

// The built app is served with the production CSP from deploy/gcp-vm/host/Caddyfile (scripts/serve.ts).
async function watchConsole(page: Page) {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.text().includes("Content Security Policy")) problems.push(message.text());
  });
  page.on("pageerror", (error) => problems.push(error.message));
  // A violation the page catches (zod's `new Function` probe) logs no CSP text, so the page reports every one itself,
  // as in scaffold.pw.ts.
  await page.exposeBinding("reportCspViolation", (_source, directive: string) => {
    problems.push(`CSP violation: ${directive}`);
  });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      window.reportCspViolation?.(event.violatedDirective);
    });
  });
  return problems;
}

// Every test fails on a CSP message, a CSP violation or a page error.
const test = base.extend<{ cleanConsole: void }>({
  cleanConsole: [
    async ({ page }, use) => {
      const problems = await watchConsole(page);
      await use();
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});

for (const viewport of [
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
]) {
  test(`a riser marked from the list travels with the message at ${viewport.width}x${viewport.height}`, async ({
    page,
  }) => {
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
  });
}

test("the sections below the split view render, and the guest call to action opens /guest", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");

  for (const name of [
    "Say what broke. Show where.",
    "One fault. One ticket.",
    "The job first. Then the key.",
  ]) {
    await expect(page.getByRole("heading", { level: 3, name })).toBeAttached();
  }
  const stats = page.getByRole("region", { name: "A demo week at Torstrasse 112" });
  await expect(stats).toContainText("Example data");
  await expect(stats.getByRole("listitem")).toHaveCount(6);

  // The guest call to action opens the guest flow.
  const tryIt = page.getByRole("link", { name: "Try the guest flow" });
  await expect(tryIt).toHaveAttribute("href", "/guest");
  await tryIt.click();
  await expect(page).toHaveURL(/\/guest$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Hi, what needs fixing in your apartment?" }),
  ).toBeVisible();
});

test("the example numbers roll up once scrolled into view, and the manifesto inks as it scrolls", async ({
  page,
}) => {
  await page.goto("/");
  const minutes = page
    .getByRole("listitem")
    .filter({ hasText: "Average time from report to technician" });
  expect(await shownDigits(minutes)).toBe("00");
  await expect(minutes).toContainText("41 min");
  await minutes.scrollIntoViewIfNeeded();
  await expect.poll(() => shownDigits(minutes)).toBe("41");

  const manifesto = page.getByRole("region", { name: "What Spare Key does" }).locator("p");
  await manifesto.scrollIntoViewIfNeeded();
  await page.mouse.wheel(0, 400);
  await expect
    .poll(() => manifesto.locator("[data-inked]").count())
    .toBe(await manifesto.locator("[data-word]").count());
});

test("reduced motion shows the example numbers at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const reports = page.getByRole("listitem").filter({ hasText: "Guest reports" });
  expect(await shownDigits(reports)).toBe("14");
  await expect(page.locator("[data-reveal]")).toHaveCount(0);
});

test("the operator call to action opens the Hausmeister view", async ({ page }) => {
  await page.route("**/brain/api/**", (route) => route.fulfill({ status: 503 }));
  await page.goto("/");
  const view = page.getByRole("link", { name: "Open the Hausmeister view" });
  await expect(view).toHaveAttribute("href", "/hausmeister");
  await view.click();
  await expect(page).toHaveURL(/\/hausmeister$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("full screen hides the sections below the chat", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "No hot water anywhere in the building" }).click();
  await expect(page.getByTestId("reply")).toBeVisible();
  await page.getByRole("button", { name: "Full screen" }).click();
  await expect(page.getByRole("region", { name: "The building" })).toBeHidden();
  await expect(page.getByRole("link", { name: "Try the guest flow" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("link", { name: "Try the guest flow" })).toBeAttached();
});

test("a chip removed from the field clears the mark in the list", async ({ page }) => {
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
});

test("the landing page is served at / with the production CSP, and the prototype address forwards there", async ({
  page,
}) => {
  const response = await page.goto("/");
  expect(response?.headers()["content-security-policy"]).toBe(csp);
  await expect(page.getByRole("heading", { level: 1, name: "SpareKey" })).toBeVisible();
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
  await page.getByRole("button", { name: "No hot water from the riser in Unit 4" }).click();
  await expect(page.getByTestId("reply")).toBeVisible();
  expect((await audit()).violations).toEqual([]);
});

for (const [text, ticket] of [
  ["I can't get the key box to open", "Getting into Unit 2"],
  ["The kitchen sink is dripping onto the floor", "Plumbing in Unit 6"],
  ["Something smells odd in here", "A host checks in"],
] as const) {
  test(`a message with nothing marked still gets a ticket: ${ticket}`, async ({ page }) => {
    await page.goto("/");
    await page.getByLabel("Describe the apartment problem").fill(text);
    await page.getByRole("button", { name: "Send problem" }).click();
    const reply = page.getByTestId("reply");
    await expect(reply).toContainText(ticket);
    await expect(reply).toContainText("mark the part in the building");
    await expect(reply).not.toContainText("Show me where it is first");
  });
}

test("a building example opens one ticket for the whole building; the chat closes into earlier reports and opens again", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "No hot water anywhere in the building" }).click();
  await expect(page.getByTestId("thinking")).toBeVisible();
  const reply = page.getByTestId("reply");
  await expect(reply).toContainText("I opened one ticket for the whole building.");
  await expect(reply).toContainText("Hot water for the whole building");

  await page.getByRole("button", { name: "Full screen" }).click();
  await expect(page.getByRole("region", { name: "The building" })).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("region", { name: "The building" })).toBeVisible();

  await page.getByRole("button", { name: "Close the chat" }).click();
  await expect(page.getByTestId("reply")).toHaveCount(0);
  // The earlier chat is listed with its time under the pills.
  const earlier = page.getByRole("button", {
    name: /^No hot water anywhere in the building \d{2}:\d{2}$/,
  });
  await earlier.click();
  await expect(page.getByTestId("reply")).toBeVisible();
  // Closing the reopened chat replaces its entry in the list instead of adding a second one.
  await page.getByRole("button", { name: "Close the chat" }).click();
  await expect(earlier).toHaveCount(1);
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

test("marks go out with an empty field, by Enter and by Send", async ({ page }) => {
  await page.goto("/");
  const picker = page.getByRole("combobox", { name: "Apartment" });
  const field = page.getByLabel("Describe the apartment problem");
  await picker.selectOption("5");
  await page.getByRole("button", { name: "Unit 5", exact: true }).click();
  await expect(field).toHaveAttribute("placeholder", "Add a detail (optional)");
  await field.press("Enter");
  await expect(page.getByTestId("reply").last()).toContainText("A closer look at Unit 5");

  await page.getByRole("button", { name: "Unit 5", exact: true }).click();
  await page.getByRole("button", { name: "Send problem" }).click();
  await expect(page.getByTestId("reply")).toHaveCount(2);
  await expect(page.getByTestId("reply").last()).toContainText("A closer look at Unit 5");
  const sent = page.getByTestId("sent-message").last();
  await expect(sent.locator("p")).toHaveCount(0);
  await expect(sent.getByRole("list", { name: "Marked parts" })).toContainText("Unit 5");
});

test("every part marked at once is sent and answered", async ({ page }) => {
  await page.goto("/");
  const picker = page.getByRole("combobox", { name: "Apartment" });
  let marked = 0;
  for (const unitId of ["1", "2", "3", "4", "5", "6", "7", "8", "9"]) {
    await picker.selectOption(unitId);
    const toggles = page.getByRole("list", { name: `Parts of Unit ${unitId}` }).getByRole("button");
    for (const toggle of await toggles.all()) {
      await toggle.click();
      marked += 1;
    }
  }
  await expect(
    page.getByRole("list", { name: "Parts sent with your message" }).getByRole("listitem"),
  ).toHaveCount(marked);
  await page.getByRole("button", { name: "Send problem" }).click();
  await expect(page.getByTestId("reply")).toContainText(
    "tickets for Units 1, 2, 3, 4, 5, 6, 7, 8 and 9",
  );
  await expect(page.getByRole("list", { name: "Parts sent with your message" })).toHaveCount(0);
});

test("examples follow the selection: building prompts first, then the unit, then the marked part", async ({
  page,
}) => {
  await page.goto("/");
  const examples = page.getByRole("group", { name: "Example guest reports" });
  await expect(examples.getByRole("button")).toHaveText([
    "No hot water anywhere in the building",
    "Heating is off on several floors",
    "The entrance door doesn't lock",
    "Water is coming through a ceiling",
  ]);
  await page.getByRole("combobox", { name: "Apartment" }).selectOption("4");
  await expect(examples.getByRole("button", { name: "No hot water in Unit 4" })).toBeVisible();
  await page.getByRole("button", { name: "Key box of Unit 4", exact: true }).click();
  await expect(
    examples.getByRole("button", { name: "The key box code for Unit 4 is wrong" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Show the whole building" }).click();
  await page.getByRole("button", { name: "Remove Key box of Unit 4" }).click();
  await expect(
    examples.getByRole("button", { name: "No hot water anywhere in the building" }),
  ).toBeVisible();
});

test("a ceiling stain in Unit 4 names Unit 7 above as the likely source and lights both", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("combobox", { name: "Apartment" }).selectOption("4");
  await page.getByRole("button", { name: "Water stain on the ceiling of Unit 4" }).click();
  const reply = page.getByTestId("reply");
  await expect(reply).toContainText("Wet ceiling in Unit 4");
  await expect(reply).toContainText("Unit 7 sits directly above Unit 4 and is the likely source");
  await expect(page.locator('[data-unit="7"][data-role="source"]')).toContainText("likely source");
  await expect(page.locator('[data-unit="4"][data-role="affected"]')).toBeAttached();
});

test("a leak in Unit 7 flags the ceiling of Unit 4 below", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("combobox", { name: "Apartment" }).selectOption("7");
  await page.getByRole("button", { name: "Unit 7", exact: true }).click();
  await page.getByLabel("Describe the apartment problem").fill("Water is leaking under the sink");
  await page.getByRole("button", { name: "Send problem" }).click();
  const reply = page.getByTestId("reply");
  await expect(reply).toContainText("Plumbing in Unit 7");
  await expect(reply).toContainText("Unit 4 sits directly below");
  await expect(page.locator('[data-unit="4"][data-role="check"]')).toContainText("check ceiling");
});
