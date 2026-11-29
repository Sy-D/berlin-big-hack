import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { OrthographicCamera, Vector3 } from "three";
import { buildings } from "../src/caretaker/buildings-layout";
import { CAMERA_DISTANCE, FILL, MODELS, VIEW } from "../src/landing/scene";
import { watchConsole } from "./watch-console";

// /caretaker draws its buildings with the landing page's scene and the textured apartment model, with a search above
// them. The case brain is not part of the built app, so the tests answer its API with Klaus Becker's two Lindenhof
// buildings and a handful of tickets. The app is served with the production CSP (scripts/serve.ts).

function required<Value>(value: Value | undefined, what: string): Value {
  if (value === undefined) throw new Error(`The generated layouts have no ${what}`);
  return value;
}
const front = required(
  buildings.find((b) => b.name === "Lindenhof Vorderhaus"),
  "Vorderhaus",
);
const back = required(
  buildings.find((b) => b.name === "Lindenhof Hinterhaus"),
  "Hinterhaus",
);
const unitId = (label: string) =>
  required(
    [...front.units, ...back.units].find((unit) => unit.label === label),
    label,
  ).id;

function ticket(id: string, fields: Record<string, string | null>) {
  return {
    id,
    title: "Ticket",
    building_id: front.id,
    hausmeister_id: "hm-1",
    status: "open",
    category: "heating_hot_water",
    priority: "P3",
    unit_id: null,
    case_id: null,
    source: "brain",
    note: "",
    jobs: [],
    alternatives: null,
    removed: false,
    archived: false,
    updated_at: "2026-11-29T10:00:00Z",
    ...fields,
  };
}

const tickets = [
  ticket("t-hot", {
    title: "No hot water in the shower",
    priority: "P1",
    unit_id: unitId("Studio 11"),
  }),
  ticket("t-key", {
    title: "Key box code did not work",
    category: "access",
    status: "done",
    unit_id: unitId("Studio 11"),
  }),
  ticket("t-cold", {
    title: "Radiator stays cold",
    priority: "P2",
    status: "blocked",
    unit_id: unitId("Balcony 21"),
  }),
  ticket("t-wifi", {
    title: "Wi-Fi drops every few minutes",
    category: "wifi",
    status: "waiting",
    building_id: back.id,
    unit_id: unitId("Loft 31"),
  }),
  ticket("t-leak", {
    title: "Water under the kitchen sink",
    category: "broken_item",
    priority: "P2",
    building_id: back.id,
    unit_id: unitId("Loft 31"),
  }),
  ticket("t-stairs", {
    title: "Stairwell light is out",
    category: "broken_item",
    priority: "P4",
    building_id: back.id,
  }),
];

async function mockBrain(page: Page) {
  await page.route("/brain/api/hausmeister", (route) =>
    route.fulfill({
      json: [
        {
          id: "hm-1",
          name: "Klaus Becker",
          area: "Berlin Prenzlauer Berg",
          buildings: [
            { id: front.id, name: front.name },
            { id: back.id, name: back.name },
          ],
          open: 4,
          blocked: 1,
        },
      ],
    }),
  );
  await page.route("/brain/api/hausmeister/tickets?hausmeister=hm-1", (route) =>
    route.fulfill({ json: tickets }),
  );
  await page.route("/brain/api/hausmeister/tickets/*", (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1);
    const found = tickets.find((candidate) => candidate.id === id);
    return found
      ? route.fulfill({ json: { ...found, history: [] } })
      : route.fulfill({ status: 404 });
  });
  await page.route("/brain/api/hausmeister/statuses", (route) =>
    route.fulfill({ json: { transitions: { open: ["acknowledged", "blocked", "done"] } } }),
  );
  await page.route("/brain/api/stream?*", (route) =>
    route.fulfill({ contentType: "text/event-stream", body: "" }),
  );
}

/**
 * Every response under 400 and no failed request, so a missing mock or asset shows up. The web-vitals beacon goes to
 * the API, which the static test server does not run.
 */
function watchNetwork(page: Page) {
  const failed: string[] = [];
  page.on("response", (response) => {
    if (new URL(response.url()).pathname === "/api/vitals") return;
    if (response.status() >= 400) failed.push(`${response.status()} ${response.url()}`);
  });
  page.on("requestfailed", (request) => failed.push(`failed ${request.url()}`));
  return failed;
}

/**
 * Waits for the popover's 180 ms entrance. Playwright clicks faster than a person can; a click on an item while it
 * still grows scrolls a short page and the scroll closes the popover.
 */
const settled = (page: Page) =>
  expect(page.locator("[data-slot=popover][data-entering]")).toHaveCount(0);

const field = (page: Page) =>
  page.getByRole("combobox", { name: "Search buildings, units and tickets" });
const flatButton = (page: Page, label: string) =>
  page.getByRole("group", { name: "Flats" }).getByRole("button", { name: new RegExp(`^${label}`) });
const buildingTab = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Buildings" })
    .getByRole("button", { name: new RegExp(`^${name}`) });

test("the caretaker view draws the building with the textured apartment; hover and tap open a flat", async ({
  page,
}) => {
  const topFloor = required(
    front.layout.units.toSorted((a, b) => b.floor - a.floor)[0],
    "top floor",
  );
  const flat = required(
    front.units.find((unit) => unit.id === topFloor.unitId),
    "top-floor flat",
  );
  const problems = await watchConsole(page);
  const failed = watchNetwork(page);
  const fetched: string[] = [];
  page.on("response", (response) => {
    const { pathname } = new URL(response.url());
    if (pathname.startsWith(MODELS)) fetched.push(pathname.slice(MODELS.length));
  });
  await mockBrain(page);
  await page.emulateMedia({ reducedMotion: "reduce" });

  await page.goto("/caretaker");
  const view = page.locator(`section[aria-label="3D view of ${front.name}"][data-ready]`);
  await expect(view).toBeAttached();
  await expect(view.locator(`[data-unit="${flat.id}"]`)).toContainText("1 open");
  await page.waitForLoadState("networkidle");
  expect(failed).toEqual([]);
  expect(fetched).toContain("apartment_textured.glb");
  expect(fetched).toContain("apartment_lightmap.png");
  expect(fetched.filter((file) => !file.startsWith("apartment_"))).toEqual([]);

  // Aim at the middle of the top-floor flat with the overview camera the scene sets for the whole building.
  const canvas = view.locator("canvas");
  const box = await canvas.boundingBox();
  if (!box) throw new Error("No canvas");
  const { target, frameWidth, frameHeight } = front.layout.overviewCamera;
  const height = Math.max(frameHeight, frameWidth / (box.width / box.height)) / FILL;
  const width = (height * box.width) / box.height;
  const camera = new OrthographicCamera(-width / 2, width / 2, height / 2, -height / 2, 0.1, 300);
  camera.position.set(...target).addScaledVector(VIEW, CAMERA_DISTANCE);
  camera.lookAt(new Vector3(...target));
  camera.updateMatrixWorld();
  const { min, max } = topFloor.bounds;
  const { x, y } = new Vector3(...min)
    .add(new Vector3(...max))
    .multiplyScalar(0.5)
    .project(camera);
  const aim = { x: box.x + ((x + 1) / 2) * box.width, y: box.y + ((1 - y) / 2) * box.height };

  // The pointer over a flat shows its card with the open tickets.
  await page.mouse.move(aim.x, aim.y);
  const card = view.locator("[data-open]");
  await expect(card).toContainText(flat.label);
  await expect(card).toContainText("Radiator stays cold");
  await page.mouse.move(box.x + 2, box.y + 2);
  await expect(card).toHaveCount(0);

  await page.mouse.click(aim.x, aim.y);
  await expect(flatButton(page, flat.label)).toHaveAttribute("aria-pressed", "true");
  expect(problems).toEqual([]);
});

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`type a flat, filter by status Open and pick the flat at ${viewport.width}px`, async ({
    page,
  }) => {
    const problems = await watchConsole(page);
    const failed = watchNetwork(page);
    await mockBrain(page);
    await page.setViewportSize(viewport);
    await page.goto("/caretaker");
    // The search's collections are built on hooks because React Aria Components collections crash under redact
    // (AGENTS.md); this suite only guards that while the build uses redact.
    await expect(page.locator("[data-renderer]")).toHaveAttribute("data-renderer", "redact");
    await expect(buildingTab(page, front.name)).toHaveAttribute("aria-pressed", "true");

    await field(page).click();
    await field(page).pressSequentially("Loft");
    const results = page.getByRole("listbox");
    await expect(results.getByRole("group", { name: "Units" }).getByRole("option")).toHaveCount(1);
    await expect(
      page.getByRole("option", { name: /^Wi-Fi drops every few minutes/ }),
    ).toBeVisible();

    // A tap outside closes the list (on a phone it covers the filters).
    await page.getByRole("heading", { level: 1, includeHidden: true }).click();
    await expect(results).toHaveCount(0);
    await page.getByRole("button", { name: /^Status/ }).click();
    const open = page.getByRole("menuitemcheckbox", { name: /^Open/ });
    await settled(page);
    await open.click();
    await expect(open).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(page.getByRole("grid", { name: "Active filters" })).toContainText("Status: Open");

    // The field kept the query; the waiting Wi-Fi ticket is gone, the open leak stays.
    await expect(field(page)).toHaveValue("Loft");
    await field(page).click();
    await expect(page.getByRole("option", { name: /^Water under the kitchen sink/ })).toBeVisible();
    await expect(page.getByRole("option", { name: /^Wi-Fi drops every few minutes/ })).toHaveCount(
      0,
    );

    // Loft 31 is in the other building: picking it switches the building and selects the flat.
    const loft = page.getByRole("option", { name: /^Loft 31 Lindenhof Hinterhaus/ });
    await settled(page);
    await loft.click();
    await expect(field(page)).toHaveValue("Loft 31, Lindenhof Hinterhaus");
    await expect(buildingTab(page, back.name)).toHaveAttribute("aria-pressed", "true");
    await expect(flatButton(page, "Loft 31")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("heading", { level: 2, name: /Tickets · Loft 31/ })).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
    expect(failed).toEqual([]);
    expect(problems).toEqual([]);
  });
}

test("the same job with the keyboard only", async ({ page }) => {
  const problems = await watchConsole(page);
  await mockBrain(page);
  await page.goto("/caretaker");
  await expect(field(page)).toBeVisible();
  for (let step = 0; step < 5; step += 1) {
    await page.keyboard.press("Tab");
    if (await field(page).evaluate((element) => element === document.activeElement)) break;
  }
  await expect(field(page)).toBeFocused();
  await page.keyboard.type("Loft");
  await expect(page.getByRole("option", { name: /^Wi-Fi drops every few minutes/ })).toBeVisible();

  // Tab leaves the field for its clear button, then the filters: Building, Status.
  for (let step = 0; step < 3; step += 1) await page.keyboard.press("Tab");
  const status = page.getByRole("button", { name: /^Status/ });
  await expect(status).toBeFocused();
  await page.keyboard.press("Enter");
  // Options that would leave nothing are disabled and skipped, so the first one focused is Open.
  const open = page.getByRole("menuitemcheckbox", { name: /^Open/ });
  await expect(open).toBeFocused();
  await page.keyboard.press("Space");
  await expect(open).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  await expect(status).toBeFocused();
  await expect(status).toHaveAccessibleName("Status 1 chosen");

  // Back to the field: ArrowDown opens the list on its first result, Enter picks it.
  for (let step = 0; step < 3; step += 1) await page.keyboard.press("Shift+Tab");
  await expect(field(page)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  const loft = page.getByRole("option", { name: /^Loft 31 Lindenhof Hinterhaus/ });
  await expect(loft).toHaveAttribute("data-focused", "true");
  await page.keyboard.press("Enter");
  await expect(flatButton(page, "Loft 31")).toHaveAttribute("aria-pressed", "true");
  await expect(buildingTab(page, back.name)).toHaveAttribute("aria-pressed", "true");

  // Past the clear button and the four filters, the chip; Backspace removes it and focus returns to the field.
  for (let step = 0; step < 6; step += 1) await page.keyboard.press("Tab");
  const chip = page.getByRole("row", { name: "Status: Open" });
  await expect(chip).toBeFocused();
  await page.keyboard.press("Backspace");
  await expect(page.getByRole("grid", { name: "Active filters" })).toHaveCount(0);
  await expect(field(page)).toBeFocused();
  expect(problems).toEqual([]);
});

test("a flat's hover card opens on keyboard focus and opens one of its tickets", async ({
  page,
}) => {
  const problems = await watchConsole(page);
  const failed = watchNetwork(page);
  await mockBrain(page);
  await page.goto("/caretaker");
  const studio = flatButton(page, "Studio 11");
  await expect(studio).toBeVisible();
  for (let step = 0; step < 30; step += 1) {
    await page.keyboard.press("Tab");
    if (await studio.evaluate((element) => element === document.activeElement)) break;
  }
  await expect(studio).toBeFocused();
  // It opens after the delay, so tabbing past does not open every card.
  const card = page.getByRole("dialog", { name: `Studio 11 in ${front.name}` });
  await expect(card).toContainText("1 open ticket");
  await expect(card).not.toContainText("Key box code did not work");
  await page.keyboard.press("Tab");
  const hot = card.getByRole("button", { name: "No hot water in the shower" });
  await expect(hot).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(card).toHaveCount(0);
  await expect(
    page.getByRole("article", { name: "Ticket No hot water in the shower" }),
  ).toBeVisible();
  await expect(studio).toHaveAttribute("aria-pressed", "true");
  expect(failed).toEqual([]);
  expect(problems).toEqual([]);
});

test("the caretaker page passes axe with the results open and with a filter menu open", async ({
  page,
}) => {
  await mockBrain(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/caretaker");
  await expect(flatButton(page, "Studio 11")).toBeVisible();
  const tags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
  // While a list or menu is open, React Aria hides the rest of the page from assistive tech, so those states are
  // audited inside the popover.
  const audit = (scope?: string) => {
    const builder = new AxeBuilder({ page }).withTags(tags);
    return (scope ? builder.include(scope) : builder).analyze();
  };
  expect((await audit()).violations).toEqual([]);
  await field(page).click();
  await field(page).pressSequentially("Lindenhof");
  await expect(page.getByRole("listbox")).toBeVisible();
  expect((await audit("[data-slot=popover]")).violations).toEqual([]);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Problem/ }).click();
  await expect(page.getByRole("menu")).toBeVisible();
  expect((await audit("[data-slot=popover]")).violations).toEqual([]);
});

test("the old /hausmeister address lands on /caretaker with its query string", async ({ page }) => {
  await page.route("/brain/api/**", (route) => route.fulfill({ status: 503 }));
  await page.goto("/hausmeister?building=bld-c4dd6b9eba2c&unit=unt-04d1cfc2733a");
  await expect(page).toHaveURL(/\/caretaker\?building=bld-c4dd6b9eba2c&unit=unt-04d1cfc2733a$/);
  await expect(page.getByText("Caretaker", { exact: true }).first()).toBeVisible();
});
