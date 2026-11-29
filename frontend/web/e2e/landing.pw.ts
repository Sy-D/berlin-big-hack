import { readFileSync } from "node:fs";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page, test as base } from "@playwright/test";
import { OrthographicCamera, Vector3 } from "three";
import { z } from "zod";
import { csp } from "../scripts/serve";
import { layout } from "../src/landing/building/building-layout";
import { partLabel, partsOfUnit } from "../src/landing/parts";
import { CAMERA_DISTANCE, FILL, MODEL_OF, MODELS, NODE_OF, VIEW } from "../src/landing/scene";
import { watchConsole } from "./watch-console";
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
  // 39 marks across nine apartments: reduced motion skips the camera moves, and the test gets twice the default time.
  test.setTimeout(60_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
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

// The textured models and their images come from the model folder, never from blob: URLs. Phones and touch screens
// get the 1024 px lightmaps, larger screens the 2048 px ones. Every fetch must succeed: GLTFLoader drops an image it
// cannot load without telling anyone.
const MODEL_FILES = ["apartment_textured.glb", "two_room_textured.glb", "studio_textured.glb"];
const DETAIL_FILES = ["apartment_planks.png", "apartment_tiles.png", "apartment_fabric.png"];
const LIGHTMAPS = ["apartment_lightmap", "two_room_lightmap", "studio_lightmap"];

async function modelFetches(page: Page) {
  const fetched: string[] = [];
  const failed: string[] = [];
  page.on("response", (response) => {
    const { pathname } = new URL(response.url());
    if (response.status() >= 400) failed.push(`${response.status()} ${pathname}`);
    if (pathname.startsWith("/models/")) fetched.push(pathname.slice("/models/textured/".length));
  });
  page.on("requestfailed", (request) => failed.push(`failed ${request.url()}`));
  await page.goto("/");
  await expect(page.locator('section[aria-label="The building"][data-ready]')).toBeAttached();
  await page.waitForLoadState("networkidle");
  return { fetched, failed };
}

test("a wide screen draws every model with its 2048 px lightmap and the shared detail textures", async ({
  page,
}) => {
  const { fetched, failed } = await modelFetches(page);
  expect(failed).toEqual([]);
  expect(fetched.toSorted()).toEqual(
    [...MODEL_FILES, ...DETAIL_FILES, ...LIGHTMAPS.map((name) => `${name}.png`)].toSorted(),
  );
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("the models load the 1024 px lightmaps and never the full-size ones", async ({ page }) => {
    const { fetched, failed } = await modelFetches(page);
    expect(failed).toEqual([]);
    expect(fetched.toSorted()).toEqual(
      [...MODEL_FILES, ...DETAIL_FILES, ...LIGHTMAPS.map((name) => `${name}_1024.png`)].toSorted(),
    );
  });
});

// Taps on the canvas reach every fitting in each kind of flat. The aim points come from the GLB: the centre of the
// fitting and the centre of each of its parts (a valve's bounds also hold the pipe to the riser, so their centre can
// be empty space). The camera is the one the scene sets for the unit in focus.
const gltfSchema = z.object({
  nodes: z.array(
    z.object({
      name: z.string().optional(),
      mesh: z.number().optional(),
      translation: z.tuple([z.number(), z.number(), z.number()]).optional(),
      rotation: z.array(z.number()).optional(),
      scale: z.array(z.number()).optional(),
    }),
  ),
  meshes: z.array(
    z.object({ primitives: z.array(z.object({ attributes: z.object({ POSITION: z.number() }) })) }),
  ),
  accessors: z.array(
    z.object({
      min: z.tuple([z.number(), z.number(), z.number()]).optional(),
      max: z.tuple([z.number(), z.number(), z.number()]).optional(),
    }),
  ),
});

function fittingAimPoints(file: string) {
  const bytes = readFileSync(new URL(`../public${MODELS}${file}`, import.meta.url));
  const length = bytes.readUInt32LE(12);
  const gltf = gltfSchema.parse(JSON.parse(bytes.subarray(20, 20 + length).toString()));
  return new Map(
    Object.entries(NODE_OF).map(([kind, name]) => {
      const node = gltf.nodes.find((candidate) => candidate.name === name);
      // The points below ignore rotation and scale, so the fittings must have neither.
      expect({ name, rotation: node?.rotation, scale: node?.scale }).toEqual({ name });
      const origin = new Vector3(...(node?.translation ?? [0, 0, 0]));
      const parts = (gltf.meshes[node?.mesh ?? -1]?.primitives ?? []).map(({ attributes }) => {
        const { min = [0, 0, 0], max = [0, 0, 0] } = gltf.accessors[attributes.POSITION] ?? {};
        return { min: new Vector3(...min), max: new Vector3(...max) };
      });
      const whole = parts.reduce(
        (bounds, part) => ({ min: bounds.min.min(part.min), max: bounds.max.max(part.max) }),
        {
          min: new Vector3(Infinity, Infinity, Infinity),
          max: new Vector3(-Infinity, -Infinity, -Infinity),
        },
      );
      const points = [whole, ...parts].map(({ min, max }) =>
        min.clone().add(max).multiplyScalar(0.5).add(origin),
      );
      return [kind, points] as const;
    }),
  );
}

for (const unitId of ["4", "5", "6"]) {
  const unit = layout.units.find((candidate) => candidate.unitId === unitId);

  test(`taps on the canvas mark every part of Unit ${unitId} (${unit?.templateId})`, async ({
    page,
  }) => {
    if (!unit) throw new Error(`No Unit ${unitId}`);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    const canvas = page.locator("section[data-ready] canvas");
    await expect(canvas).toBeVisible();
    await page.getByRole("combobox", { name: "Apartment" }).selectOption(unitId);
    await expect(page.getByRole("button", { name: "Show the whole building" })).toBeVisible();
    const box = await canvas.boundingBox();
    if (!box) throw new Error("No canvas");

    const { target, frameWidth, frameHeight } = unit.camera;
    const height = Math.max(frameHeight, frameWidth / (box.width / box.height)) / FILL;
    const width = (height * box.width) / box.height;
    const camera = new OrthographicCamera(-width / 2, width / 2, height / 2, -height / 2, 0.1, 300);
    camera.position.set(...target).addScaledVector(VIEW, CAMERA_DISTANCE);
    camera.lookAt(new Vector3(...target));
    camera.updateMatrixWorld();
    const aimPoints = fittingAimPoints(MODEL_OF[unit.templateId]);
    const pressed = page
      .getByRole("list", { name: `Parts of Unit ${unitId}` })
      .locator('button[aria-pressed="true"]');

    for (const part of partsOfUnit(unitId).filter((candidate) => candidate.kind !== "unit")) {
      const toggle = page.getByRole("button", { name: partLabel(part), exact: true });
      let marked = false;
      for (const point of aimPoints.get(part.kind) ?? []) {
        const { x, y } = point
          .clone()
          .add(new Vector3(...unit.transform.position))
          .project(camera);
        const at = { x: box.x + ((x + 1) / 2) * box.width, y: box.y + ((1 - y) / 2) * box.height };
        const before = await pressed.count();
        // Inside the unit in focus every tap marks something: the fitting, another one or the unit itself.
        await page.mouse.click(at.x, at.y);
        await expect(pressed).not.toHaveCount(before);
        if ((await toggle.getAttribute("aria-pressed")) === "true") {
          marked = true;
          break;
        }
        await page.mouse.click(at.x, at.y);
        await expect(pressed).toHaveCount(before);
      }
      expect(marked, `${partLabel(part)} marked by a tap`).toBe(true);
    }
  });
}

test("without WebGL 2 the still of the textured building stands in and the list still marks", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    // SAFETY: the override keeps the original signature and only answers null for webgl2.
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      ...args: Parameters<typeof getContext>
    ) {
      return args[0] === "webgl2" ? null : getContext.apply(this, args);
    } as typeof getContext;
  });
  await page.goto("/");
  const still = page.getByRole("img", { name: /Units 4 and 7 on the shared hot-water riser/ });
  await expect(still).toBeVisible();
  await expect
    .poll(() => still.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBe(980);
  const riser = page.getByRole("button", { name: "Riser in Unit 4", exact: true });
  await riser.click();
  await expect(riser).toHaveAttribute("aria-pressed", "true");
});
